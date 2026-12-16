import { eq, desc } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, runs, agents, tasks, cards } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    return await db
      .select({
        id: runs.id, status: runs.status, model: runs.model,
        inputTokens: runs.inputTokens, outputTokens: runs.outputTokens,
        costUsd: runs.costUsd, startedAt: runs.startedAt, finishedAt: runs.finishedAt,
        createdAt: runs.createdAt,
        exitState: runs.exitState,
        agentName: agents.name,
        cardTitle: cards.title,
        cardNumber: cards.githubNumber,
      })
      .from(runs)
      .leftJoin(agents, eq(agents.id, runs.agentId))
      .leftJoin(tasks, eq(tasks.id, runs.taskId))
      .leftJoin(cards, eq(cards.id, tasks.cardId))
      .where(eq(runs.orgId, org.id))
      .orderBy(desc(runs.createdAt))
      .limit(50)
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
