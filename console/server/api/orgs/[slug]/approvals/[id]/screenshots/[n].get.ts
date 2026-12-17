// QA's screenshots, read with the factory's own access: the approver needs no GitHub account, also for a private repository (D2).
import { and, eq } from 'drizzle-orm'
import { useDb } from '../../../../../../db'
import { approvalRequests, cards, orgs, repoLinks, tasks } from '../../../../../../db/schema'
import { repoImage } from '../../../../../../utils/delivery'
import { getInstallationToken } from '../../../../../../utils/github-token'

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

export default defineEventHandler(async (event) => {
  if (!event.context.session) throw createError({ status: 401 })
  const { slug, id, n } = event.context.params as { slug: string; id: string; n: string }
  try {
    const [row] = await useDb().select({ payload: approvalRequests.payload, link: repoLinks }).from(approvalRequests)
      .innerJoin(orgs, eq(orgs.id, approvalRequests.orgId)).innerJoin(tasks, eq(tasks.id, approvalRequests.taskId))
      .innerJoin(cards, eq(cards.id, tasks.cardId)).innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
      .where(and(eq(approvalRequests.id, id), eq(orgs.slug, slug), eq(repoLinks.orgId, orgs.id)))
    const url = (row?.payload as { screenshots?: unknown[] } | undefined)?.screenshots?.[Number(n)]
    // Checked again here: a member can write a payload too, and this reads with the factory's token
    const image = typeof url === 'string' ? repoImage(url, row!.link.repo) : null
    if (!row || !image) throw createError({ statusCode: 404 })
    const token = await getInstallationToken(row.link.githubInstallationId, { repositories: [row.link.repo.split('/')[1]!], permissions: { contents: 'read' } })
    const res = await fetch(`https://api.github.com/repos/${row.link.repo}/contents/${encodeURI(image.path)}?ref=${image.ref}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw createError({ statusCode: res.status === 404 ? 404 : 502 })
    setResponseHeaders(event, {
      'content-type': TYPES[image.path.split('.').at(-1)!.toLowerCase()]!, 'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=3600', // the address names a commit, so the image never changes
    })
    return Buffer.from(await res.arrayBuffer())
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    console.error('[screenshot]', err)
    throw createError({ statusCode: 502 }) // an image tag cannot show `{ _degraded: true }`
  }
})
