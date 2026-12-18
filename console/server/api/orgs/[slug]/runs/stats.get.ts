import { eq, gte, sql } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, runs } from '../../../../db/schema'

// Returns 7-day daily run counts + success rate for the org dashboard (FBR-61)
export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs)
      .where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

    const rows = await db.select({
      day: sql<string>`date_trunc('day', ${runs.createdAt})::date::text`,
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(*) filter (where ${runs.status} = 'done')::int`,
      failed: sql<number>`count(*) filter (where ${runs.status} = 'failed')::int`,
      finished: sql<number>`count(*) filter (where ${runs.status} not in ('queued', 'running'))::int`,
    })
      .from(runs)
      .where(eq(runs.orgId, org.id))
      .groupBy(sql`date_trunc('day', ${runs.createdAt})`)
      .orderBy(sql`date_trunc('day', ${runs.createdAt})`)

    // Fill gaps for the last 7 days
    const days: Record<string, { total: number; done: number; failed: number; finished: number }> = {}
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000)
      const key = d.toISOString().slice(0, 10)
      days[key] = { total: 0, done: 0, failed: 0, finished: 0 }
    }
    for (const r of rows) {
      const key = r.day.slice(0, 10)
      if (key in days) days[key] = { total: r.total, done: r.done, failed: r.failed, finished: r.finished }
    }

    const dailyStats = Object.entries(days).map(([day, s]) => ({ day, ...s }))
    const totals = dailyStats.reduce((acc, d) => ({
      total: acc.total + d.total, done: acc.done + d.done, failed: acc.failed + d.failed, finished: acc.finished + d.finished,
    }), { total: 0, done: 0, failed: 0, finished: 0 })
    // a queued or running run has not succeeded or failed yet
    const successRate = totals.finished > 0
      ? Math.round((totals.done / totals.finished) * 100)
      : null

    return { dailyStats, totals, successRate }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
