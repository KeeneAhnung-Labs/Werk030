// FBR-11: Marketing request → GitHub issue (dept:marketing label)
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, repoLinks } from '../../../../db/schema'
import { and, eq } from 'drizzle-orm'
import { attachmentsMarkdown } from '../../../../../shared/attachments'
import { attachmentsSchema } from '../../../../utils/attachments'
import { fileRequest } from '../../../../utils/requests'
import { wakeWorkers } from '../../../../utils/run-queue'

const input = z.object({
  repo: z.string(),
  type: z.enum(['landing', 'seo', 'campaign', 'content']),
  goal: z.string().min(10),
  audience: z.string().min(5),
  deadline: z.string(), // ISO date string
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

    const typeLabel: Record<string, string> = { landing: 'Landing page', seo: 'SEO', campaign: 'Campaign', content: 'Content' }
    const body = [
      `**Type:** ${typeLabel[data.data.type] ?? data.data.type}`,
      `**Goal:** ${data.data.goal}`,
      `**Audience:** ${data.data.audience}`,
      `**Deadline:** ${data.data.deadline}`,
      attachmentsMarkdown(data.data.attachments),
    ].filter(Boolean).join('\n\n')

    const filed = await fileRequest(db, link, session.principalId, {
      kind: 'marketing', title: `${typeLabel[data.data.type]}: ${data.data.goal.slice(0, 80)}`, body, detail: { type: data.data.type },
    })
    if (filed.taskId) await wakeWorkers(filed.taskId)
    return filed
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
