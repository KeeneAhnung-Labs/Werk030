import { eq, desc } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { agents, runs, orgs } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const roster = await db.select().from(agents).where(eq(agents.orgId, org.id)).orderBy(desc(agents.createdAt))
    // Attach latest run status to each agent
    const enriched = await Promise.all(roster.map(async (a) => {
      const [latest] = await db.select({ status: runs.status, costUsd: runs.costUsd })
        .from(runs).where(eq(runs.agentId, a.id)).orderBy(desc(runs.createdAt)).limit(1)
      return { ...a, latestRunStatus: latest?.status ?? null }
    }))
    return enriched
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
