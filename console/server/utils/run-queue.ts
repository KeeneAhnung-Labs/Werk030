// The one place a run is queued from the console (assign, and Start on a card).
import { and, desc, eq, inArray, ne } from 'drizzle-orm'
import { createError } from 'h3'
import { approvalRequests, runs, type Agent } from '../db/schema'
import type { Db } from '../db'

/** Throws 409 for a proposed card a person has not approved (FBR-13): the last decision on it counts. */
export async function queueRun(
  db: Db, orgId: string, taskId: string, agent: Pick<Agent, 'id' | 'model'>, startedBy: string | null,
): Promise<void> {
  const [asked] = await db.select({ status: approvalRequests.status }).from(approvalRequests)
    .where(and(eq(approvalRequests.taskId, taskId), eq(approvalRequests.kind, 'spec-approval'))).orderBy(desc(approvalRequests.createdAt)).limit(1)
  if (asked && asked.status !== 'approved') throw createError({ statusCode: 409, message: 'A person has to approve this card first' })
  await db.insert(runs).values({ orgId, taskId, agentId: agent.id, model: agent.model, status: 'queued', startedBy })
}

/** The task now belongs to `keep`: other agents stop working on it, and a running container is killed (holdRun). */
export async function stopOtherRuns(db: Db, taskId: string, keep: string): Promise<void> {
  await db.update(runs).set({ status: 'cancelled', exitState: 'stopped: the task was given to someone else', finishedAt: new Date(), runToken: null })
    .where(and(eq(runs.taskId, taskId), ne(runs.agentId, keep), inArray(runs.status, ['queued', 'running'])))
}

/** Best effort, after the run is committed: the workers also poll every 30 s. */
export async function wakeWorkers(taskId: string): Promise<void> {
  try {
    const { connect } = await import('@nats-io/transport-node')
    const nc = await connect({ servers: process.env.NATS_URL ?? 'nats://localhost:4222', timeout: 2000 })
    nc.publish('factory.wake', new TextEncoder().encode(taskId))
    await nc.drain()
  } catch { /* the poll catches it */ }
}
