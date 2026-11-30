import { useDb } from '../../../../db'
import { cards, orgs } from '../../../../db/schema'
import { and, desc, eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const { slug } = event.context.params!
  const q = getQuery(event)
  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug as string))
    if (!org) throw createError({ status: 404 })
    const where = [eq(cards.orgId, org.id)]
    if (q.status) where.push(eq(cards.status, q.status as string))
    if (q.kind) where.push(eq(cards.kind, q.kind as 'issue' | 'pr'))
    return await db.select().from(cards).where(and(...where)).orderBy(desc(cards.githubUpdatedAt))
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
