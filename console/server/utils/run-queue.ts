// The one place a run is queued from the console (assign, and Start on a card).
import { runs, type Agent } from '../db/schema'
import type { Db } from '../db'

export async function queueRun(db: Db, orgId: string, taskId: string, agent: Pick<Agent, 'id' | 'model'>): Promise<void> {
  await db.insert(runs).values({ orgId, taskId, agentId: agent.id, model: agent.model, status: 'queued' })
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
