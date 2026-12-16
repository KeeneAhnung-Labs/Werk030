import { and, eq, desc, getTableColumns } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { tasks, orgs, cards } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const { status } = getQuery(event)
    const where = [eq(tasks.orgId, org.id)]
    if (typeof status === 'string') where.push(eq(tasks.status, status as 'needs-you'))
    return await db
      .select({ ...getTableColumns(tasks), cardTitle: cards.title, cardNumber: cards.githubNumber, cardUrl: cards.url })
      .from(tasks)
      .leftJoin(cards, and(eq(cards.id, tasks.cardId), eq(cards.orgId, org.id)))
      .where(and(...where))
      .orderBy(desc(tasks.updatedAt))
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
