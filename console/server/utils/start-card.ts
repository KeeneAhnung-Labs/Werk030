// "Start" on a card: the card gets a task, the task gets an agent, the run is queued.
import { and, desc, eq, inArray, ne } from 'drizzle-orm'
import { createError } from 'h3'
import { agents, cards, runs, tasks } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { ensureAgentPrincipal } from './member'
import { queueRun } from './run-queue'

export interface StartCard { orgId: string; cardId: string; agentId: string; actorId: string }

/** Throws 404 for anything outside the org, 409 or 422 when the card may not start. Returns the task id. */
export async function startCard(db: Db, { orgId, cardId, agentId, actorId }: StartCard): Promise<string> {
  return db.transaction(async (tx) => {
    // The card row lock makes a second click wait, then see the first run
    const [card] = await tx.select().from(cards).where(and(eq(cards.id, cardId), eq(cards.orgId, orgId))).for('update')
    if (!card) throw createError({ statusCode: 404 })
    if (card.kind !== 'issue' || card.status !== 'open') throw createError({ statusCode: 422, message: 'Only an open issue can be started' })

    const [agent] = await tx.select().from(agents).where(and(eq(agents.id, agentId), eq(agents.orgId, orgId)))
    if (!agent) throw createError({ statusCode: 404, message: 'Agent not found' })
    if (agent.pausedAt) throw createError({ statusCode: 409, message: 'This agent is paused' })

    const [live] = await tx.select({ id: runs.id }).from(runs).innerJoin(tasks, eq(tasks.id, runs.taskId))
      .where(and(eq(tasks.cardId, card.id), eq(runs.orgId, orgId), inArray(runs.status, ['queued', 'running']))).limit(1)
    if (live) throw createError({ statusCode: 409, message: 'An agent is already working on this card' })

    // No membership: the agent gets attribution, not access (see ensureAgentPrincipal)
    await ensureAgentPrincipal(tx, agent)
    const taskId = await openTask(tx, orgId, card.id, agent.id)
    await queueRun(tx, orgId, taskId, agent)
    await logActivity(tx, { orgId, actorId, action: 'task.assigned', targetType: 'task', targetId: taskId, detail: { assigneeId: agent.id, cardId: card.id } })
    return taskId
  })
}

/** The card's unfinished task if it has one (an earlier run failed or waits), else a new one. */
async function openTask(tx: Db, orgId: string, cardId: string, assigneeId: string): Promise<string> {
  const [open] = await tx.select({ id: tasks.id }).from(tasks)
    .where(and(eq(tasks.cardId, cardId), eq(tasks.orgId, orgId), ne(tasks.status, 'done')))
    .orderBy(desc(tasks.updatedAt)).limit(1)
  if (open) {
    await tx.update(tasks).set({ assigneeId, status: 'pending', updatedAt: new Date() }).where(eq(tasks.id, open.id))
    return open.id
  }
  const [created] = await tx.insert(tasks).values({ orgId, cardId, assigneeId }).returning({ id: tasks.id })
  return created!.id
}
