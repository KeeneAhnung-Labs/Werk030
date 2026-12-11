// Run claiming against real Postgres: the driver's result shape, the caps (FNFR-08) and waiting runs
import { test, expect, beforeAll, afterAll, beforeEach, describe } from 'bun:test'
import { eq } from 'drizzle-orm'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { claimNextRun, executeRun } from '../../workers/queue'
import { repoFor } from '../../workers/workspace'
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

describe.skipIf(noDocker)('a whole run (real DB, stand-in claude)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-run-e2e-'))
  const saved = { PATH: process.env.PATH, fallback: process.env.ADAPTER_FALLBACK_CLAUDE_P, secret: process.env.RUN_TOKEN_SECRET }
  const result = { type: 'result', is_error: false, result: 'ok', total_cost_usd: 0.5, usage: { input_tokens: 4, output_tokens: 2 } }

  beforeAll(() => {
    writeFileSync(join(dir, 'claude'), `#!/bin/sh\necho '${JSON.stringify(result)}'\n`)
    chmodSync(join(dir, 'claude'), 0o755)
    Object.assign(process.env, { PATH: `${dir}:${saved.PATH}`, ADAPTER_FALLBACK_CLAUDE_P: 'true', RUN_TOKEN_SECRET: 'e2e-secret-e2e-secret-e2e-secret-000' })
  })
  afterAll(() => {
    Object.assign(process.env, { PATH: saved.PATH, ADAPTER_FALLBACK_CLAUDE_P: saved.fallback, RUN_TOKEN_SECRET: saved.secret })
    rmSync(dir, { recursive: true, force: true })
  })

  test('queued → claimed → done, with the cost on the run, the day and the budget', async () => {
    await env.db.delete(runs)
    const [budget] = await env.db.insert(budgets).values({ orgId, scope: 'org', period: 'daily', limitUsd: '10' }).returning()
    await addRun('queued')
    const claimed = await claimNextRun(env.db)
    await executeRun(env.db, claimed!)
    const done = await statusOf(claimed!.id)
    expect(done.exitState).toBe('done: ok')
    expect(done).toMatchObject({ status: 'done', inputTokens: 4, outputTokens: 2, costUsd: '0.500000', runToken: null })
    const [day] = await env.db.select().from(dailySpend).where(eq(dailySpend.orgId, orgId))
    expect(Number(day.spendUsd)).toBe(0.5)
    const [spent] = await env.db.select().from(budgetSpend).where(eq(budgetSpend.budgetId, budget.id))
    expect(Number(spent.spendUsd)).toBe(0.5)
  })

  test('a run stopped while it works stays stopped, and its cost is still recorded', async () => {
    await addRun('queued')
    const claimed = await claimNextRun(env.db)
    await env.db.update(runs).set({ status: 'cancelled', exitState: 'stopped-by-user' }).where(eq(runs.id, claimed!.id))
    await executeRun(env.db, claimed!)
    expect(await statusOf(claimed!.id)).toMatchObject({ status: 'cancelled', exitState: 'stopped-by-user', costUsd: '0.500000' })
  })

  test('a card task gets a read-only token for its own repository only', async () => {
    const [link] = await env.db.insert(repoLinks).values({ orgId, repo: 'acme/web', defaultBranch: 'trunk', githubInstallationId: 42 }).returning()
    const [card] = await env.db.insert(cards).values({ orgId, repoLinkId: link.id, githubNumber: 3, kind: 'issue', title: 'T', url: 'http://x/3' }).returning()
    const [task] = await env.db.insert(tasks).values({ orgId, cardId: card.id }).returning()
    const asked: unknown[] = []
    const source = await repoFor(env.db, task, async (...args) => { asked.push(args); return 'tok' })
    expect(source).toMatchObject({ url: 'https://github.com/acme/web.git', branch: 'trunk', token: 'tok', card: { number: 3 } })
    expect(asked).toEqual([[42, { repositories: ['web'], permissions: { contents: 'read' } }]])
  })
})
