import { eq, desc, sql } from 'drizzle-orm'
import { berlinName } from '../../../../../shared/nickname'
import { useDb } from '../../../../db'
import { orgs, runs, agents, tasks, cards, principals } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const rows = await db
      .select({
        id: runs.id, status: runs.status, model: runs.model,
        inputTokens: runs.inputTokens, outputTokens: runs.outputTokens,
        costUsd: runs.costUsd, startedAt: runs.startedAt, finishedAt: runs.finishedAt,
        createdAt: runs.createdAt,
        exitState: runs.exitState,
        agentName: agents.name,
        cardTitle: cards.title,
        cardNumber: cards.githubNumber,
        personId: principals.id,
        personName: principals.name,
      })
      .from(runs)
      .leftJoin(agents, eq(agents.id, runs.agentId))
      .leftJoin(tasks, eq(tasks.id, runs.taskId))
      .leftJoin(cards, eq(cards.id, tasks.cardId))
      .leftJoin(principals, eq(principals.id, sql`coalesce(${runs.startedBy}, ${agents.accountableHumanId})`))
      .where(eq(runs.orgId, org.id))
      .orderBy(desc(runs.createdAt))
      .limit(50)
    // The one place a nickname on a public pull request is matched to the person
    return rows.map((r) => ({ ...r, personNickname: r.personId && berlinName(r.personId) }))
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
