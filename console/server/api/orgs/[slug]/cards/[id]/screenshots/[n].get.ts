// Screenshots in a pull request's text, for the Friday summary (FBR-42). GitHub owns the text, so it is read now (FRN-01).
import { and, eq } from 'drizzle-orm'
import { useDb } from '../../../../../../db'
import { cards, orgs, repoLinks } from '../../../../../../db/schema'
import { readDelivery } from '../../../../../../utils/delivery'
import { pullRequestTexts, readRepoImage } from '../../../../../../utils/repo-files'

export default defineEventHandler(async (event) => {
  if (!event.context.session) throw createError({ status: 401 })
  const { slug, id, n } = event.context.params as { slug: string; id: string; n: string }
  try {
    const [row] = await useDb().select({ number: cards.githubNumber, link: repoLinks }).from(cards)
      .innerJoin(orgs, eq(orgs.id, cards.orgId)).innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
      .where(and(eq(cards.id, id), eq(cards.kind, 'pr'), eq(orgs.slug, slug), eq(repoLinks.orgId, orgs.id)))
    const [text] = row ? await pullRequestTexts(row.link, [row.number]) : []
    const image = row && await readRepoImage(row.link, readDelivery(text ?? '', row.link.repo).screenshots[Number(n)])
    if (!image) throw createError({ statusCode: 404 })
    setResponseHeaders(event, { 'content-type': image.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' })
    return image.bytes
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    console.error('[screenshot]', err)
    throw createError({ statusCode: 502 })
  }
})
