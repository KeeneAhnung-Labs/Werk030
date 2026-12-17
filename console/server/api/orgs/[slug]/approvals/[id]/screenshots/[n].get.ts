// QA's screenshots of a delivery that waits for acceptance (FBR-22).
import { and, eq } from 'drizzle-orm'
import { useDb } from '../../../../../../db'
import { approvalRequests, cards, orgs, repoLinks, tasks } from '../../../../../../db/schema'
import { readRepoImage } from '../../../../../../utils/repo-files'

export default defineEventHandler(async (event) => {
  if (!event.context.session) throw createError({ status: 401 })
  const { slug, id, n } = event.context.params as { slug: string; id: string; n: string }
  try {
    const [row] = await useDb().select({ payload: approvalRequests.payload, link: repoLinks }).from(approvalRequests)
      .innerJoin(orgs, eq(orgs.id, approvalRequests.orgId)).innerJoin(tasks, eq(tasks.id, approvalRequests.taskId))
      .innerJoin(cards, eq(cards.id, tasks.cardId)).innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
      .where(and(eq(approvalRequests.id, id), eq(orgs.slug, slug), eq(repoLinks.orgId, orgs.id)))
    const image = row && await readRepoImage(row.link, (row.payload as { screenshots?: unknown[] } | null)?.screenshots?.[Number(n)])
    if (!image) throw createError({ statusCode: 404 })
    // The address names a commit, so the image never changes
    setResponseHeaders(event, { 'content-type': image.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' })
    return image.bytes
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    console.error('[screenshot]', err)
    throw createError({ statusCode: 502 }) // an image tag cannot show `{ _degraded: true }`
  }
})
