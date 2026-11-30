// Weekly agent performance metrics computation (FBR-49, FNFR-98)
import { eq, and, sql, gte } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { agents, tasks, runs, approvalRequests, agentMetrics } from '../server/db/schema'

function lastSunday(): string {
  const d = new Date()
  d.setDate(d.getDate() - d.getDay())  // back to Sunday
  return d.toISOString().slice(0, 10)
}

export async function computeWeeklyMetrics(db: NodePgDatabase<Record<string, unknown>>): Promise<void> {
  const weekStart = lastSunday()
  const allAgents = await db.select({ id: agents.id, orgId: agents.orgId })
    .from(agents)
    .where(sql`paused_at IS NULL`)

  for (const agent of allAgents) {
    const [completed] = await db.select({ n: sql<number>`count(*)::int` })
      .from(tasks).where(and(eq(tasks.assigneeId, agent.id), eq(tasks.status, 'done'), gte(tasks.updatedAt, sql`${weekStart}::date`)))
    const [bounced] = await db.select({ n: sql<number>`count(*)::int` })
      .from(tasks).where(and(eq(tasks.assigneeId, agent.id), eq(tasks.status, 'pending'), gte(tasks.updatedAt, sql`${weekStart}::date`)))
    const [appReq] = await db.select({ n: sql<number>`count(*)::int` })
      .from(approvalRequests).where(and(eq(approvalRequests.requestedBy, agent.id), gte(approvalRequests.createdAt, sql`${weekStart}::date`)))
    const [appApproved] = await db.select({ n: sql<number>`count(*)::int` })
      .from(approvalRequests).where(and(eq(approvalRequests.requestedBy, agent.id), eq(approvalRequests.status, 'approved'), gte(approvalRequests.decidedAt, sql`${weekStart}::date`)))
    const [cost] = await db.select({ total: sql<string>`coalesce(sum(cost_usd), 0)::text` })
      .from(runs).where(and(eq(runs.agentId, agent.id), gte(runs.finishedAt, sql`${weekStart}::date`)))

    await db.execute(sql`
      INSERT INTO agent_metrics (agent_id, org_id, week_start, tasks_completed, tasks_bounced,
        approvals_requested, approvals_approved, total_cost_usd, computed_at)
      VALUES (${agent.id}, ${agent.orgId}, ${weekStart}, ${completed.n ?? 0}, ${bounced.n ?? 0},
        ${appReq.n ?? 0}, ${appApproved.n ?? 0}, ${cost.total ?? '0'}, now())
      ON CONFLICT (agent_id, week_start) DO UPDATE SET
        tasks_completed = EXCLUDED.tasks_completed,
        tasks_bounced = EXCLUDED.tasks_bounced,
        approvals_requested = EXCLUDED.approvals_requested,
        approvals_approved = EXCLUDED.approvals_approved,
        total_cost_usd = EXCLUDED.total_cost_usd,
        computed_at = now()
    `)
  }
  console.log(`[metrics] computed week ${weekStart} for ${allAgents.length} agents`)
}
