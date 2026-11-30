import { eq, and, desc } from 'drizzle-orm'
import { useDb } from '../../../../../db'
import { agents, agentMetrics, orgs } from '../../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const agentId = event.context.params!.id as string
    const [agent] = await db.select({ id: agents.id }).from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.orgId, org.id)))
    if (!agent) throw createError({ status: 404 })
    const metrics = await db.select().from(agentMetrics)
      .where(eq(agentMetrics.agentId, agentId))
      .orderBy(desc(agentMetrics.weekStart))
      .limit(12)
    return {
      agent_id: agentId,
      metrics: metrics.map(m => ({
        week_start: m.weekStart,
        tasks_completed: m.tasksCompleted,
        tasks_bounced: m.tasksBounced,
        approval_rate: m.approvalsRequested > 0
          ? Math.round((m.approvalsApproved / m.approvalsRequested) * 100) / 100
          : null,
        cost_usd: m.totalCostUsd,
      })),
    }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
