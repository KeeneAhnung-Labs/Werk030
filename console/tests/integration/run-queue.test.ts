import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { connect } from '@nats-io/transport-node'
import { eq } from 'drizzle-orm'
import { agents, orgs, runs, tasks } from '../../server/db/schema'
import { stopOtherRuns, wakeWorkers } from '../../server/utils/run-queue'
import { noDocker, startTestEnv, type TestEnv } from './helpers'

describe.skipIf(noDocker)('run queue', () => {
  let env: TestEnv
  beforeAll(async () => { env = await startTestEnv() }, 120_000)
  afterAll(async () => { await env?.stop() })

  test('a task given to another agent stops the open runs of the others, and no finished one', async () => {
    const [org] = await env.db.insert(orgs).values({ slug: 'q', name: 'Q' }).returning()
    const orgId = org!.id
    const [a, b] = await env.db.insert(agents).values(['A', 'B'].map((name) => ({ orgId, name, agentRole: 'build-agent' as const }))).returning()
    const [task] = await env.db.insert(tasks).values({ orgId }).returning()
    await env.db.insert(runs).values([
      { orgId, taskId: task!.id, agentId: a!.id, model: 'm', status: 'queued' },
      { orgId, taskId: task!.id, agentId: a!.id, model: 'm', status: 'done' },
      { orgId, taskId: task!.id, agentId: b!.id, model: 'm', status: 'queued' },
    ])
    await stopOtherRuns(env.db as never, task!.id, b!.id)
    const rows = await env.db.select({ agent: runs.agentId, status: runs.status }).from(runs).where(eq(runs.taskId, task!.id))
    expect(rows.map((r) => `${r.agent === a!.id ? 'A' : 'B'} ${r.status}`).sort()).toEqual(['A cancelled', 'A done', 'B queued'])
  })

  test('the workers are woken with the task, and a NATS that is down is no error', async () => {
    const before = process.env.NATS_URL
    try {
      process.env.NATS_URL = env.natsUrl
      const nc = await connect({ servers: env.natsUrl })
      const heard = nc.subscribe('factory.wake', { max: 1 })
      await nc.flush()
      await wakeWorkers('task-1')
      for await (const m of heard) expect(m.string()).toBe('task-1')
      await nc.close()
      process.env.NATS_URL = 'nats://127.0.0.1:1'
      await wakeWorkers('task-2')
    } finally {
      if (before === undefined) delete process.env.NATS_URL
      else process.env.NATS_URL = before
    }
  })
})
