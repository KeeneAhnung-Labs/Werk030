// Run claiming against real Postgres: the driver's result shape, the caps (FNFR-08) and waiting runs
import { test, expect, beforeAll, afterAll, beforeEach, describe } from 'bun:test'
import { eq } from 'drizzle-orm'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { claimNextRun, executeRun } from '../../workers/queue'
import { repoFor } from '../../workers/workspace'
import { signCrewTask } from '../../workers/crew'
import { stubDocker } from '../stub-docker'
import { orgs, agents, tasks, runs, cards, repoLinks, budgets, budgetSpend, dailySpend } from '../../server/db/schema'

let env: TestEnv
let orgId: string
let agentId: string
let taskId: string

beforeAll(async () => {
  if (noDocker) return
  env = await startTestEnv()
  const [org] = await env.db.insert(orgs).values({ slug: 'claim-int', name: 'Claim Org' }).returning()
  const [agent] = await env.db.insert(agents).values({ orgId: org.id, name: 'A', agentRole: 'build-agent' }).returning()
  const [task] = await env.db.insert(tasks).values({ orgId: org.id }).returning()
  orgId = org.id; agentId = agent.id; taskId = task.id
}, 90_000)

afterAll(async () => { await env?.stop() })

async function addRun(status: 'queued' | 'running', over: Partial<typeof runs.$inferInsert> = {}) {
  const [r] = await env.db.insert(runs).values({
    orgId, taskId, agentId, model: 'claude-sonnet-4-6', status,
    startedAt: status === 'running' ? new Date() : null, ...over,
  }).returning()
  return r
}

const statusOf = async (id: string) => (await env.db.select().from(runs).where(eq(runs.id, id)))[0]

describe.skipIf(noDocker)('run claiming (real DB)', () => {
  beforeEach(async () => { await env.db.delete(runs) })

  test('claims the oldest queued run with camelCase fields', async () => {
    const queued = await addRun('queued')
    const claimed = await claimNextRun(env.db)
    expect(claimed?.id).toBe(queued.id)
    expect(claimed?.orgId).toBe(orgId)
    expect(claimed?.status).toBe('running')
  })

  test('a run does not count itself: the 4th slot is usable', async () => {
    for (let i = 0; i < 3; i++) await addRun('running')
    const queued = await addRun('queued')
    expect((await claimNextRun(env.db))?.id).toBe(queued.id)
  })

  test('at the cap the run stays queued and says why', async () => {
    for (let i = 0; i < 4; i++) await addRun('running')
    const queued = await addRun('queued')
    expect(await claimNextRun(env.db)).toBeNull()
    const after = await statusOf(queued.id)
    expect(after.status).toBe('queued')
    expect(after.exitState).toContain('concurrency cap')
  })

  test('a run that must wait does not block a later one', async () => {
    for (let i = 0; i < 2; i++) await addRun('running', { model: 'claude-opus-5' })
    const blocked = await addRun('queued', { model: 'claude-opus-5', createdAt: new Date(Date.now() - 60_000) })
    const free = await addRun('queued')
    expect((await claimNextRun(env.db))?.id).toBe(free.id)
    expect((await statusOf(blocked.id)).status).toBe('queued')
  })

  test('two claims at once cannot pass the cap', async () => {
    for (let i = 0; i < 3; i++) await addRun('running')
    await addRun('queued'); await addRun('queued')
    const claimed = await Promise.all([claimNextRun(env.db), claimNextRun(env.db)])
    expect(claimed.filter(Boolean)).toHaveLength(1)
  })

  test('a run left running by a dead worker is failed and frees its slot', async () => {
    const stale = await addRun('running', { startedAt: new Date(Date.now() - 3 * 3600_000) })
    for (let i = 0; i < 3; i++) await addRun('running')
    const queued = await addRun('queued')
    expect((await claimNextRun(env.db))?.id).toBe(queued.id)
    expect((await statusOf(stale.id)).status).toBe('failed')
  })
})

describe.skipIf(noDocker)('a whole run (real DB, stand-in docker and crews)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-run-e2e-'))
  const names = ['PATH', 'RUN_TOKEN_SECRET', 'CREWS_URL', 'CREWS_SERVICE_SECRET'] as const
  const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]))
  const calls: { run_id: string; timestamp: number; signature: string; task: Record<string, string>; _subject: string }[] = []
  let reply = () => Response.json({ output: 'Card: add the export button' })
  const crews = Bun.serve({ port: 0, fetch: async (req) => { calls.push(await req.json()); return reply() } })

  beforeAll(() => {
    Object.assign(process.env, {
      PATH: `${dir}:${saved.PATH}`, RUN_TOKEN_SECRET: 'e2e-secret-e2e-secret-e2e-secret-000',
      CREWS_URL: `http://localhost:${crews.port}`, CREWS_SERVICE_SECRET: 'crew-secret',
    })
  })
  afterAll(() => {
    for (const n of names) { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n] }
    crews.stop(true)
    rmSync(dir, { recursive: true, force: true })
  })

  async function crewRun() {
    const [agent] = await env.db.insert(agents).values({ orgId, name: 'S', agentRole: 'spec-agent' }).returning()
    const [task] = await env.db.insert(tasks).values({ orgId, handoff: { description: 'Customers need an export' } }).returning()
    await addRun('queued', { agentId: agent.id, taskId: task.id })
    const claimed = await claimNextRun(env.db)
    await executeRun(env.db, claimed!)
    const [after] = await env.db.select().from(tasks).where(eq(tasks.id, task.id))
    return { done: await statusOf(claimed!.id), task: after }
  }

  test('queued → claimed → done, with the cost on the run, the day and the budget', async () => {
    stubDocker(dir)
    await env.db.delete(runs)
    const [budget] = await env.db.insert(budgets).values({ orgId, scope: 'org', period: 'daily', limitUsd: '10' }).returning()
    await addRun('queued')
    const claimed = await claimNextRun(env.db)
    await executeRun(env.db, claimed!)
    const done = await statusOf(claimed!.id)
    expect(done.exitState).toStartWith('done: all good')
    expect(done).toMatchObject({ status: 'done', inputTokens: 15, outputTokens: 3, costUsd: '0.250000', runToken: null })
    const [day] = await env.db.select().from(dailySpend).where(eq(dailySpend.orgId, orgId))
    expect(Number(day.spendUsd)).toBe(0.25)
    const [spent] = await env.db.select().from(budgetSpend).where(eq(budgetSpend.budgetId, budget.id))
    expect(Number(spent.spendUsd)).toBe(0.25)
  })

  test('pressing Stop kills the container and the run stays stopped', async () => {
    stubDocker(dir, { extra: `while [ ! -f '${dir}/killed' ]; do sleep 0.2; done` })
    await env.db.delete(runs)
    await addRun('queued')
    const claimed = await claimNextRun(env.db)
    const working = executeRun(env.db, claimed!)
    await Bun.sleep(500)
    await env.db.update(runs).set({ status: 'cancelled', exitState: 'stopped-by-user' }).where(eq(runs.id, claimed!.id))
    await working
    expect(existsSync(join(dir, 'killed'))).toBe(true)
    expect(await statusOf(claimed!.id)).toMatchObject({ status: 'cancelled', exitState: 'stopped-by-user', costUsd: '0.250000' })
  }, 30_000)

  test('a spec agent goes to the crews service and its draft waits for a person', async () => {
    await env.db.delete(runs)
    const { done, task } = await crewRun()
    expect(done).toMatchObject({ status: 'done', exitState: 'done: Card: add the export button' })
    expect(calls[0]._subject).toBe('factory.crew.spec')
    expect(calls[0].task).toMatchObject({ description: 'Customers need an export', org_name: 'Claim Org', locale: 'en' })
    expect(calls[0].signature).toBe(signCrewTask('crew-secret', calls[0].timestamp, calls[0].run_id, calls[0].task))
    expect(task.status).toBe('needs-you')
    expect(task.handoff).toMatchObject({ description: 'Customers need an export', evidence: 'Card: add the export button', nextActorRole: 'human' })
  })

  test('a crews service that refuses is a failed run, not a done one', async () => {
    reply = () => Response.json({ detail: 'unauthorized' }, { status: 401 })
    await env.db.delete(runs)
    const { done, task } = await crewRun()
    expect(done).toMatchObject({ status: 'failed', exitState: 'error: crews service answered 401' })
    expect(task.status).toBe('pending')
  })

  test('a card task gets a read-only token for its own repository only', async () => {
    const [link] = await env.db.insert(repoLinks).values({ orgId, repo: 'acme/web', defaultBranch: 'trunk', githubInstallationId: 42 }).returning()
    const [card] = await env.db.insert(cards).values({ orgId, repoLinkId: link.id, githubNumber: 3, kind: 'issue', title: 'T', url: 'http://x/3' }).returning()
    const [task] = await env.db.insert(tasks).values({ orgId, cardId: card.id }).returning()
    const asked: unknown[] = []
    const source = await repoFor(env.db, task, async (...args) => { asked.push(args); return 'tok' })
    expect(source).toMatchObject({ url: 'https://github.com/acme/web.git', branch: 'trunk', token: 'tok', repo: 'acme/web', card: { number: 3 } })
    expect(asked).toEqual([[42, { repositories: ['web'], permissions: { contents: 'read' } }]])
  })
})
