// FBR-10: Business request → GitHub issue (dept:business label)
// FBR-14: Duplicate detection — rejects if an open issue with similar problem exists
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, repoLinks } from '../../../../db/schema'
import { and, eq } from 'drizzle-orm'
import { getInstallationToken } from '../../../../utils/github-token'
import { attachmentsMarkdown } from '../../../../../shared/attachments'
import { berlinName } from '../../../../../shared/nickname'
import { approverByEmail } from '../../../../utils/approver'
import { attachmentsSchema } from '../../../../utils/attachments'
import { fileRequest } from '../../../../utils/requests'
import { wakeWorkers } from '../../../../utils/run-queue'

async function checkForDuplicate(repo: string, problem: string, token: string): Promise<string | null> {
  // Search open issues for similar title (first 60 chars of problem)
  const q = encodeURIComponent(`repo:${repo} is:issue is:open in:title ${problem.slice(0, 60)}`)
  const res = await fetch(`https://api.github.com/search/issues?q=${q}&per_page=3`, {
    headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github+json' },
  })
  if (!res.ok) return null  // don't block on GitHub search failure
  const data = await res.json() as { total_count: number; items: Array<{ html_url: string; title: string }> }
  return data.total_count > 0 && data.items[0] ? data.items[0].html_url : null
}

const input = z.object({
  repo: z.string(),
  problem: z.string().min(10),
  expectedResult: z.string().min(10),
  brRef: z.string().optional(),
  approver: z.string().min(1),
  urgency: z.enum(['low', 'medium', 'high']),
  attachments: attachmentsSchema,
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const { slug } = event.context.params!
  const data = input.safeParse(await readBody(event))
  if (!data.success) throw createError({ status: 422, message: data.error.message })

  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug as string))
    if (!org) throw createError({ status: 404 })
    const [link] = await db.select().from(repoLinks).where(and(eq(repoLinks.orgId, org.id), eq(repoLinks.repo, data.data.repo)))
    if (!link) throw createError({ status: 422, message: 'Repo not linked to this org' })

    const approver = await approverByEmail(db, org.id, data.data.approver)
    if (!approver) throw createError({ status: 422, message: 'Nobody with this email can approve cards here. Use the address of an approver or the owner.' })

    const token = await getInstallationToken(link.githubInstallationId)

    // FBR-14: Duplicate detection
    const duplicateUrl = await checkForDuplicate(data.data.repo, data.data.problem, token)
    if (duplicateUrl) {
      throw createError({ status: 409, message: `A similar open request already exists: ${duplicateUrl}` })
    }

    const body = [
      `**Problem:** ${data.data.problem}`,
      `**Expected result:** ${data.data.expectedResult}`,
      data.data.brRef ? `**Requirement reference:** ${data.data.brRef}` : null,
      // The issue may be public: a nickname, never the address (FBR-45)
      `**Approver:** ${berlinName(approver.id)} (a factory nickname; the console shows who it is)`,
      `**Urgency:** ${data.data.urgency}`,
      attachmentsMarkdown(data.data.attachments),
    ].filter(Boolean).join('\n\n')

    const filed = await fileRequest(db, link, session.principalId, {
      kind: 'business', title: data.data.problem.slice(0, 100), body, detail: { urgency: data.data.urgency }, approverId: approver.id,
    })
    if (filed.taskId) await wakeWorkers(filed.taskId)
    return filed
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
