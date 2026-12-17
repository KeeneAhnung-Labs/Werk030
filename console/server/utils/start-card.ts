// "Start" on a card: the card gets a task, the task gets an agent, the run is queued.
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm'
import { createError } from 'h3'
import { agents, cards, runs, tasks, type Agent } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { ensureAgentPrincipal } from './member'
import { queueRun } from './run-queue'

/** `actorId` is null when news from GitHub started it: then the agent itself is the actor. */
export interface StartCard { orgId: string; cardId: string; agentId: string; actorId: string | null }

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

    await ensureAgentPrincipal(tx, agent)
    const taskId = await openTask(tx, orgId, card.id, agent.id)
    await queueRun(tx, orgId, taskId, agent, actorId)
    await logActivity(tx, { orgId, actorId: actorId ?? agent.id, action: 'task.assigned', targetType: 'task', targetId: taskId, detail: { assigneeId: agent.id, cardId: card.id } })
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

/** The org's longest-serving agent in this role that is not paused. */
async function freeAgent(tx: Db, orgId: string, role: Agent['agentRole']): Promise<Agent | undefined> {
  const [agent] = await tx.select().from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.agentRole, role), isNull(agents.pausedAt))).orderBy(asc(agents.createdAt)).limit(1)
  return agent
}

/**
 * A new request goes to the org's spec agent, once (FBR-12). Returns the task, or null when it already has one or
 * no spec agent is free: then a person presses Start on the card.
 */
export async function startSpec(
  db: Db, { orgId, cardId, actorId, approverId }: { orgId: string; cardId: string; actorId: string | null; approverId?: string },
): Promise<string | null> {
  return db.transaction(async (tx) => {
    await tx.select({ id: cards.id }).from(cards).where(eq(cards.id, cardId)).for('update')
    const [had] = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.cardId, cardId)).limit(1)
    const agent = await freeAgent(tx, orgId, 'spec-agent')
    if (had || !agent) return null
    const taskId = await startCard(tx, { orgId, cardId, agentId: agent.id, actorId })
    if (approverId) await tx.update(tasks).set({ handoff: { approverId } }).where(eq(tasks.id, taskId))
    return taskId
  })
}

/** A merged PR goes to the org's launch agent (FBR-30). Null when none is hired or free. Call once per PR: the caller checks. */
export async function startLaunch(tx: Db, orgId: string, cardId: string, description: string): Promise<{ taskId: string; agentId: string } | null> {
  const agent = await freeAgent(tx, orgId, 'launch-agent')
  if (!agent) return null
  await ensureAgentPrincipal(tx, agent)
  const [task] = await tx.insert(tasks).values({ orgId, cardId, assigneeId: agent.id, handoff: { description } }).returning({ id: tasks.id })
  await queueRun(tx, orgId, task!.id, agent, null)
  await logActivity(tx, { orgId, actorId: agent.id, action: 'task.assigned', targetType: 'task', targetId: task!.id, detail: { assigneeId: agent.id, cardId } })
  return { taskId: task!.id, agentId: agent.id }
}

/** A proposed card's task: nobody's yet, and nobody can start it before a person approves the card (run-queue.ts). */
export async function openProposedTask(tx: Db, orgId: string, cardId: string): Promise<string> {
  const [task] = await tx.insert(tasks).values({ orgId, cardId }).returning({ id: tasks.id })
  return task!.id
}

interface Answer { question: string; answer: string }

/** What people told the agent about this task. Every later run on it reads this. */
const withAnswer = (handoff: unknown, a: Answer) => {
  const notes = (handoff ?? {}) as { answers?: Answer[] }
  return { ...notes, answers: [...(notes.answers ?? []), a] }
}

/** The work is not done after all: a person can press Start again, and the agent reads why. */
export async function reopenTask(tx: Db, orgId: string, taskId: string, why: Answer): Promise<void> {
  const [task] = await tx.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId))).for('update')
  if (task) await tx.update(tasks).set({ handoff: withAnswer(task.handoff, why), status: 'pending', updatedAt: new Date() }).where(eq(tasks.id, taskId))
}

export async function finishTask(tx: Pick<Db, 'update'>, orgId: string, taskId: string): Promise<void> {
  await tx.update(tasks).set({ status: 'done', updatedAt: new Date() }).where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)))
}

/**
 * Keeps the answer with the task, so every later run on it reads it, and queues a run for the agent that asked.
 * Returns false when there is nothing to go on with: the task is done or went to someone else, the agent already
 * works on it, or it is not an agent the factory runs.
 */
export async function resumeWithAnswer(
  tx: Db, a: { orgId: string; taskId: string; agentId: string; actorId: string; question: string; answer: string },
): Promise<boolean> {
  const [task] = await tx.select().from(tasks).where(and(eq(tasks.id, a.taskId), eq(tasks.orgId, a.orgId))).for('update')
  if (!task) return false
  const [agent] = await tx.select().from(agents).where(and(eq(agents.id, a.agentId), eq(agents.orgId, a.orgId)))
  const [live] = await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.taskId, task.id), inArray(runs.status, ['queued', 'running']))).limit(1)
  const resume = !!agent && task.assigneeId === agent.id && task.status !== 'done' && !live
  await tx.update(tasks).set({
    handoff: withAnswer(task.handoff, { question: a.question, answer: a.answer }), updatedAt: new Date(), ...(resume && { status: 'pending' as const }),
  }).where(eq(tasks.id, task.id))
  if (resume) await queueRun(tx, a.orgId, task.id, agent, a.actorId)
  return resume
}
