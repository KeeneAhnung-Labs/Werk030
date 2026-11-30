// FBR-11: Marketing request → GitHub issue (dept:marketing label)
import { z } from 'zod'
import { useDb } from '../../../../db'
import { activity, orgs, repoLinks } from '../../../../db/schema'
import { and, eq } from 'drizzle-orm'
import { getInstallationToken } from '../../../../utils/github-token'
import { attachmentsMarkdown } from '../../../../../shared/attachments'
import { attachmentsSchema } from '../../../../utils/attachments'

const body = z.object({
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
  const data = body.safeParse(await readBody(event))
  if (!data.success) throw createError({ status: 422, message: data.error.message })

  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug as string))
    if (!org) throw createError({ status: 404 })
    const [link] = await db.select().from(repoLinks).where(and(eq(repoLinks.orgId, org.id), eq(repoLinks.repo, data.data.repo)))
    if (!link) throw createError({ status: 422, message: 'Repo not linked to this org' })

    const token = await getInstallationToken(link.githubInstallationId)
    const typeLabel: Record<string, string> = { landing: 'aterrizaje', seo: 'SEO', campaign: 'campaña', content: 'contenido' }
    const issueBody = [
      `**Tipo:** ${typeLabel[data.data.type] ?? data.data.type}`,
      `**Objetivo:** ${data.data.goal}`,
      `**Audiencia:** ${data.data.audience}`,
      `**Fecha límite:** ${data.data.deadline}`,
      attachmentsMarkdown(data.data.attachments),
    ].filter(Boolean).join('\n\n')

    const res = await fetch(`https://api.github.com/repos/${data.data.repo}/issues`, {
      method: 'POST',
      headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: `${typeLabel[data.data.type]}: ${data.data.goal.slice(0, 80)}`, body: issueBody, labels: ['dept:marketing'] }),
    })
    if (!res.ok) throw createError({ status: 502, message: `GitHub: ${res.status}` })
    const issue = await res.json() as { number: number; html_url: string }

    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'request.marketing.created', targetType: 'github_issue',
      detail: { repo: data.data.repo, issueNumber: issue.number, type: data.data.type },
      evidenceUrl: issue.html_url,
    })
    return { issueUrl: issue.html_url, issueNumber: issue.number }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
