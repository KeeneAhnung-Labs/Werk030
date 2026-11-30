import { eq, and, desc } from 'drizzle-orm'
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
    const rows = await db.select().from(approvalRequests)
      .where(and(...conditions)).orderBy(desc(approvalRequests.createdAt))
    // Attach task title for the UI
    const enriched = await Promise.all(rows.map(async (r) => {
      if (!r.taskId) return { ...r, taskTitle: null }
      const [t] = await db.select({ cardId: tasks.cardId }).from(tasks).where(eq(tasks.id, r.taskId))
      if (!t?.cardId) return { ...r, taskTitle: null }
      const [c] = await db.select({ title: cards.title }).from(cards).where(eq(cards.id, t.cardId))
      return { ...r, taskTitle: c?.title ?? null }
    }))
    return enriched
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
