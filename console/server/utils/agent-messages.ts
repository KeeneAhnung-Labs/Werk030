// The one send path for agent messages (FADR-09 §1-§4). Routes call sendAgentMessage; nothing else writes messages.
// Order: dedupe, role check, rate limit, resolve thread/task/recipient, one transaction, then best-effort comment + nudge.
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  activity, agentMessageReceipts, agentMessages, agentThreads, approvalRequests, cards, memberships, principals, repoLinks, runs, tasks,
} from '../db/schema'
import { canSendAgentMessage, githubComment, threadHasRoom, type SendBody } from './agent-message-rules'
import { getInstallationToken } from './github-token'
import type { AgentMember } from './member'
import { neutraliseMentions } from './mentions'
import { messageLimiter } from './rate-limit'

export class MessageError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** For catch blocks of agent routes: known errors keep their status; anything else is a 503, never `200 {_degraded:true}`,
 *  so an agent never believes a lost message was sent (deliberate exception to AGENTS.md rule 6). */
export function failClosed(err: unknown): never {
  if (err instanceof MessageError) throw createError({ statusCode: err.status, message: err.message })
  if ((err as { statusCode?: number }).statusCode) throw err
  console.error('[agent messages]', err)
  throw createError({ statusCode: 503 })
}

interface Recipient { id: string; human: boolean; needsYou: boolean; humanId?: string }
type Db = any // drizzle instance: the app's or a test's

const isUniqueViolation = (e: unknown) => (e as { code?: string }).code === '23505'

async function logRefusal(db: Db, from: AgentMember, action: string, detail: object) {
  await db.insert(activity).values({ orgId: from.orgId, actorId: from.principalId, action, targetType: 'principal', targetId: from.principalId, detail })
}

async function findDuplicate(db: Db, from: AgentMember, clientMessageId?: string) {
  if (!clientMessageId) return null
  const [row] = await db.select().from(agentMessages).where(and(
    eq(agentMessages.orgId, from.orgId), eq(agentMessages.fromPrincipalId, from.principalId), eq(agentMessages.clientMessageId, clientMessageId),
  ))
  return row ?? null
}

// A thread of this org and task, or the task a new thread will belong to. Both checked against the org (AGENTS.md rule 5).
async function resolveThreadAndTask(db: Db, from: AgentMember, body: SendBody) {
  let taskId = body.taskId
  let thread: typeof agentThreads.$inferSelect | undefined
  if (body.threadId) {
    ;[thread] = await db.select().from(agentThreads).where(and(eq(agentThreads.id, body.threadId), eq(agentThreads.orgId, from.orgId)))
    if (!thread || (body.taskId && body.taskId !== thread.taskId)) throw new MessageError(404, 'Thread not found')
    taskId = thread.taskId
  }
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId!), eq(tasks.orgId, from.orgId)))
  if (!task) throw new MessageError(404, 'Task not found')
  return { thread, task }
}

// An agent writes only about work it has: a task assigned to it now or that it ran before, or a thread where it was asked.
async function isItsWork(db: Db, from: AgentMember, { thread, task }: Awaited<ReturnType<typeof resolveThreadAndTask>>): Promise<boolean> {
  if (task.assigneeId === from.principalId) return true
  const [ran] = await db.select({ id: runs.id }).from(runs).where(and(eq(runs.taskId, task.id), eq(runs.agentId, from.principalId))).limit(1)
  if (ran || !thread) return !!ran
  const [asked] = await db.select({ id: agentMessages.id }).from(agentMessages)
    .where(and(eq(agentMessages.threadId, thread.id), eq(agentMessages.toPrincipalId, from.principalId))).limit(1)
  return !!asked
}

// The sending agent's accountable human, who must be a person in this org. Tasks have no accountable human of their own.
async function accountableHuman(db: Db, from: AgentMember): Promise<string | null> {
  const [me] = await db.select({ humanId: principals.accountableHumanId }).from(principals).where(eq(principals.id, from.principalId))
  if (!me?.humanId) return null
  const [h] = await db.select({ id: principals.id }).from(principals)
    .innerJoin(memberships, eq(memberships.principalId, principals.id))
    .where(and(eq(principals.id, me.humanId), eq(principals.kind, 'human'), eq(memberships.orgId, from.orgId)))
  return h?.id ?? null
}

async function resolveRecipient(db: Db, from: AgentMember, body: SendBody, task: typeof tasks.$inferSelect): Promise<Recipient> {
  const toRole = 'role' in body.to ? body.to.role : null
  if (!toRole) {
    const [p] = await db.select({ id: principals.id, kind: principals.kind }).from(principals)
      .where(and(eq(principals.id, (body.to as { principalId: string }).principalId), eq(principals.orgId, from.orgId)))
    if (!p) throw new MessageError(404, 'Recipient not found')
    if (p.id === from.principalId) throw new MessageError(422, 'An agent cannot message itself')
    return { id: p.id, human: p.kind === 'human', needsYou: p.kind === 'human' && body.kind === 'ask', humanId: p.id }
  }
  // Role address: the task's assignee when it holds that role; otherwise the sender's accountable human decides (FBR-60).
  if (task.assigneeId) {
    const [a] = await db.select({ id: principals.id, kind: principals.kind, agentRole: principals.agentRole }).from(principals)
      .where(and(eq(principals.id, task.assigneeId), eq(principals.orgId, from.orgId)))
    if (a?.kind === 'agent' && a.agentRole === toRole && a.id !== from.principalId) return { id: a.id, human: false, needsYou: false }
  }
  const humanId = await accountableHuman(db, from)
  if (!humanId) throw new MessageError(422, 'No agent holds that role on this task and the sender has no accountable human')
  return { id: humanId, human: true, needsYou: true, humanId }
}

type Outcome = { message: typeof agentMessages.$inferSelect } | { capped: true }

async function record(db: Db, from: AgentMember, body: SendBody, ctx: Awaited<ReturnType<typeof resolveThreadAndTask>>, to: Recipient): Promise<Outcome> {
  return db.transaction(async (tx: Db): Promise<Outcome> => {
    let thread = ctx.thread
    if (thread) {
      ;[thread] = await tx.select().from(agentThreads).where(eq(agentThreads.id, thread!.id)).for('update') // serialises the counter
      if (thread!.stoppedAt) return { capped: true }
      if (!to.human && !threadHasRoom(thread!.agentExchanges)) {
        await tx.update(agentThreads).set({ stoppedAt: new Date() }).where(eq(agentThreads.id, thread!.id))
        const humanId = await accountableHuman(tx, from)
        if (humanId) await insertAsk(tx, from, ctx.task.id, humanId, { threadId: thread!.id, reason: 'thread-cap', kind: body.kind })
        await tx.insert(activity).values({ orgId: from.orgId, actorId: from.principalId, action: 'agent.thread.stopped', targetType: 'task', targetId: ctx.task.id, detail: { threadId: thread!.id } })
        return { capped: true }
      }
    } else {
      ;[thread] = await tx.insert(agentThreads).values({ orgId: from.orgId, taskId: ctx.task.id }).returning()
    }
    const [message] = await tx.insert(agentMessages).values({
      orgId: from.orgId, threadId: thread!.id, taskId: ctx.task.id, kind: body.kind, fromPrincipalId: from.principalId,
      toPrincipalId: to.id, text: body.text, links: body.links, clientMessageId: body.clientMessageId ?? null,
    }).returning()
    if (!to.human) await tx.update(agentThreads).set({ agentExchanges: thread!.agentExchanges + 1 }).where(eq(agentThreads.id, thread!.id))
    await tx.insert(agentMessageReceipts).values({ messageId: message.id, principalId: to.id, orgId: from.orgId })
    if (to.needsYou && to.humanId) await insertAsk(tx, from, ctx.task.id, to.humanId, { threadId: thread!.id, messageId: message.id, kind: body.kind, from: from.name, text: body.text })
    await tx.insert(activity).values({
      orgId: from.orgId, actorId: from.principalId, action: 'agent.message', targetType: 'task', targetId: ctx.task.id,
      detail: { messageId: message.id, threadId: thread!.id, kind: body.kind, to: to.id },
    })
    return { message }
  })
}

const insertAsk = (tx: Db, from: AgentMember, taskId: string, assigneeId: string, payload: object) =>
  tx.insert(approvalRequests).values({ orgId: from.orgId, kind: 'agent-ask', taskId, requestedBy: from.principalId, assigneeId, payload })

// Best effort after commit: the message is already recorded, so neither failure loses it (handoff.post.ts does the same).
export async function postComment(db: Db, role: string, taskId: string, body: Pick<SendBody, 'kind' | 'text' | 'links'>): Promise<'posted' | 'skipped' | 'failed'> {
  try {
    const [t] = await db.select({ cardId: tasks.cardId }).from(tasks).where(eq(tasks.id, taskId))
    if (!t?.cardId) return 'skipped'
    const [card] = await db.select({ n: cards.githubNumber, link: cards.repoLinkId }).from(cards).where(eq(cards.id, t.cardId))
    const [repo] = card ? await db.select({ repo: repoLinks.repo, inst: repoLinks.githubInstallationId }).from(repoLinks).where(eq(repoLinks.id, card.link)) : []
    if (!card || !repo) return 'skipped'
    const token = await getInstallationToken(repo.inst)
    const res = await fetch(`https://api.github.com/repos/${repo.repo}/issues/${card.n}/comments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: githubComment(role, body.kind, neutraliseMentions(body.text), body.links) }),
    })
    return res.ok ? 'posted' : 'failed'
  } catch { return 'failed' }
}

// IDs only, never text (FADR-03): the recipient reads the message from the console.
// shortcut: connects per message like assign.post.ts; reuse one connection before real volume
export async function nudge(orgId: string, toId: string, ids: object): Promise<'published' | 'failed'> {
  try {
    const { connect } = await import('@nats-io/transport-node')
    const nc = await connect({ servers: process.env.NATS_URL ?? 'nats://localhost:4222', timeout: 2000 })
    nc.publish(`factory.agent.msg.${orgId}.${toId}`, new TextEncoder().encode(JSON.stringify(ids)))
    await nc.drain()
    return 'published'
  } catch { return 'failed' }
}

export interface SendResult { message: { id: string; threadId: string; taskId: string; kind: string; toPrincipalId: string }; duplicate: boolean; github?: string; nudge?: string }

const view = (m: typeof agentMessages.$inferSelect) => ({ id: m.id, threadId: m.threadId, taskId: m.taskId, kind: m.kind, toPrincipalId: m.toPrincipalId })

export async function sendAgentMessage(db: Db, from: AgentMember, body: SendBody): Promise<SendResult> {
  const dup = await findDuplicate(db, from, body.clientMessageId)
  if (dup) return { message: view(dup), duplicate: true }
  if (!canSendAgentMessage(from.role)) {
    await logRefusal(db, from, 'agent.message.refused', { role: from.role })
    throw new MessageError(403, 'This agent role may not send messages')
  }
  if (!messageLimiter.allow(from.principalId)) {
    await logRefusal(db, from, 'agent.message.rate_limited', { limitPerMinute: 30 })
    throw new MessageError(429, 'Too many messages; slow down')
  }
  const ctx = await resolveThreadAndTask(db, from, body)
  if (!(await isItsWork(db, from, ctx))) {
    await logRefusal(db, from, 'agent.message.refused', { taskId: ctx.task.id, reason: 'not its task' })
    throw new MessageError(403, 'This task is not assigned to you')
  }
  const to = await resolveRecipient(db, from, body, ctx.task)
  let out: Outcome
  try {
    out = await record(db, from, body, ctx, to)
  } catch (err) {
    const again = isUniqueViolation(err) ? await findDuplicate(db, from, body.clientMessageId) : null // a concurrent retry won
    if (again) return { message: view(again), duplicate: true }
    throw err
  }
  if ('capped' in out) throw new MessageError(409, 'This thread has stopped and goes to a person')
  const [github, wake] = await Promise.all([
    postComment(db, from.role, ctx.task.id, body),
    nudge(from.orgId, to.id, { messageId: out.message.id, threadId: out.message.threadId, taskId: out.message.taskId }),
  ])
  return { message: view(out.message), duplicate: false, github, nudge: wake }
}

/** A person's answer in a thread. It opens a thread that had stopped, with a fresh count: a person has stepped in (FADR-09 §4). */
export async function recordAnswer(tx: Db, a: { orgId: string; threadId: string; from: string; to: string; text: string }): Promise<typeof agentMessages.$inferSelect | null> {
  const [thread] = await tx.update(agentThreads).set({ stoppedAt: null, agentExchanges: 0 })
    .where(and(eq(agentThreads.id, a.threadId), eq(agentThreads.orgId, a.orgId))).returning()
  if (!thread) return null
  const [message] = await tx.insert(agentMessages).values({
    orgId: a.orgId, threadId: thread.id, taskId: thread.taskId, kind: 'answer', fromPrincipalId: a.from, toPrincipalId: a.to, text: a.text,
  }).returning()
  await tx.insert(agentMessageReceipts).values({ messageId: message.id, principalId: a.to, orgId: a.orgId })
  return message
}

/** The last messages of a thread, oldest first, for the person who has to answer. */
export async function threadTail(db: Db, orgId: string, threadId: string): Promise<Array<{ from: string; kind: string; text: string }>> {
  const rows = await db.select({ from: principals.name, kind: agentMessages.kind, text: agentMessages.text }).from(agentMessages)
    .innerJoin(principals, eq(principals.id, agentMessages.fromPrincipalId))
    .where(and(eq(agentMessages.threadId, threadId), eq(agentMessages.orgId, orgId))).orderBy(desc(agentMessages.createdAt)).limit(10)
  return rows.reverse()
}

/** Oldest first, at most 20, for the recipient only. `only`: one task, and only what agents wrote. That is what a
 *  run reads (FADR-09 §3.3): a person's answer already reaches the run through the task notes (resumeWithAnswer). */
export async function listUnread(db: Db, me: { orgId: string; principalId: string }, only?: { taskId: string }) {
  const rows = await db.select({
    id: agentMessages.id, threadId: agentMessages.threadId, taskId: agentMessages.taskId, kind: agentMessages.kind,
    text: agentMessages.text, links: agentMessages.links, createdAt: agentMessages.createdAt,
    fromPrincipalId: agentMessages.fromPrincipalId, fromRole: sql<string>`coalesce(${principals.agentRole}, 'person')`, fromName: principals.name,
  }).from(agentMessageReceipts)
    .innerJoin(agentMessages, eq(agentMessages.id, agentMessageReceipts.messageId))
    .innerJoin(principals, eq(principals.id, agentMessages.fromPrincipalId))
    .where(and(
      eq(agentMessageReceipts.principalId, me.principalId), eq(agentMessageReceipts.orgId, me.orgId), isNull(agentMessageReceipts.ackedAt),
      only && eq(agentMessages.taskId, only.taskId), only && eq(principals.kind, 'agent'),
    ))
    .orderBy(asc(agentMessages.createdAt)).limit(20)
  return { messages: rows }
}

/** Marks only the caller's own receipts; ids of anyone else's messages are ignored. */
export async function ackMessages(db: Db, me: { orgId: string; principalId: string }, ids: string[]) {
  const done = await db.update(agentMessageReceipts).set({ ackedAt: new Date() }).where(and(
    eq(agentMessageReceipts.principalId, me.principalId), eq(agentMessageReceipts.orgId, me.orgId),
    inArray(agentMessageReceipts.messageId, ids), isNull(agentMessageReceipts.ackedAt),
  )).returning({ id: agentMessageReceipts.messageId })
  return { acked: done.length }
}
