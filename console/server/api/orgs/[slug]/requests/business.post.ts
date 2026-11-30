// FBR-10: Business request → GitHub issue (dept:business label)
// FBR-14: Duplicate detection — rejects if an open issue with similar problem exists
import { z } from 'zod'
import { useDb } from '../../../../db'
import { activity, orgs, repoLinks } from '../../../../db/schema'
import { and, eq } from 'drizzle-orm'
import { getInstallationToken } from '../../../../utils/github-token'
import { attachmentsMarkdown } from '../../../../../shared/attachments'
import { attachmentsSchema } from '../../../../utils/attachments'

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

const body = z.object({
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
  const data = body.safeParse(await readBody(event))
  if (!data.success) throw createError({ status: 422, message: data.error.message })

  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug as string))
    if (!org) throw createError({ status: 404 })
    const [link] = await db.select().from(repoLinks).where(and(eq(repoLinks.orgId, org.id), eq(repoLinks.repo, data.data.repo)))
    if (!link) throw createError({ status: 422, message: 'Repo not linked to this org' })

    const token = await getInstallationToken(link.githubInstallationId)

    // FBR-14: Duplicate detection
    const duplicateUrl = await checkForDuplicate(data.data.repo, data.data.problem, token)
    if (duplicateUrl) {
      throw createError({ status: 409, message: `A similar open request already exists: ${duplicateUrl}` })
    }

    const issueBody = [
      `**Problem:** ${data.data.problem}`,
      `**Expected result:** ${data.data.expectedResult}`,
      data.data.brRef ? `**Requirement reference:** ${data.data.brRef}` : null,
      `**Approver:** ${data.data.approver}`,
      `**Urgency:** ${data.data.urgency}`,
      attachmentsMarkdown(data.data.attachments),
    ].filter(Boolean).join('\n\n')

    const res = await fetch(`https://api.github.com/repos/${data.data.repo}/issues`, {
      method: 'POST',
      headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: data.data.problem.slice(0, 100), body: issueBody, labels: ['dept:business'] }),
    })
    if (!res.ok) throw createError({ status: 502, message: `GitHub: ${res.status}` })
    const issue = await res.json() as { number: number; html_url: string }

    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'request.business.created', targetType: 'github_issue',
      detail: { repo: data.data.repo, issueNumber: issue.number, urgency: data.data.urgency },
      evidenceUrl: issue.html_url,
    })
    return { issueUrl: issue.html_url, issueNumber: issue.number }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
