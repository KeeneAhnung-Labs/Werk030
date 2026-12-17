import { eq, and, desc, getTableColumns } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, approvalRequests, tasks, cards } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const { status, kind } = getQuery(event) as { status?: string; kind?: string }
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const conditions = [eq(approvalRequests.orgId, org.id)]
    if (status) conditions.push(eq(approvalRequests.status, status as 'pending'))
    if (kind) conditions.push(eq(approvalRequests.kind, kind as 'spec-approval'))
    return await db.select({ ...getTableColumns(approvalRequests), taskTitle: cards.title }).from(approvalRequests)
      .leftJoin(tasks, eq(tasks.id, approvalRequests.taskId)).leftJoin(cards, eq(cards.id, tasks.cardId))
      .where(and(...conditions)).orderBy(desc(approvalRequests.createdAt))
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
