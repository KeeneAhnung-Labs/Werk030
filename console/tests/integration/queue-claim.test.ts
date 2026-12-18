// Run claiming against real Postgres: the driver's result shape, the caps (FNFR-08) and waiting runs
import { test, expect, beforeAll, afterAll, beforeEach, describe } from 'bun:test'
import { eq } from 'drizzle-orm'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { claimNextRun, executeRun, finishRun, sourceFor } from '../../workers/queue'
import { ensureAgentPrincipal } from '../../server/utils/member'
import { berlinName } from '../../shared/nickname'
import { repoFor } from '../../workers/workspace'
import type { GitHubIo } from '../../server/utils/github-token'
import { signCrewTask } from '../../workers/crew'
import { stubDocker } from '../stub-docker'
import {
  orgs, principals, agents, tasks, runs, cards, repoLinks, budgets, budgetSpend, dailySpend, agentThreads, agentMessages, agentMessageReceipts,
} from '../../server/db/schema'

let env: TestEnv
let orgId: string
let agentId: string
let taskId: string

beforeAll(async () => {
  if (noDocker) return
  env = await startTestEnv()
  const [org] = await env.db.insert(orgs).values({ slug: 'claim-int', name: 'Claim Org' }).returning()
  const [agent] = await env.db.insert(agents).values({ orgId: org.id, name: 'A', agentRole: 'build-agent' }).returning()
  await ensureAgentPrincipal(env.db, agent)
  const [task] = await env.db.insert(tasks).values({ orgId: org.id, assigneeId: agent.id }).returning()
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

  test('an agent never starts on a task that is not assigned to it, and the next run still starts', async () => {
    const [other] = await env.db.insert(agents).values({ orgId, name: 'B', agentRole: 'build-agent' }).returning()
    const [nobodys] = await env.db.insert(tasks).values({ orgId }).returning()
    const wrongAgent = await addRun('queued', { agentId: other.id, createdAt: new Date(Date.now() - 2000) })
    const unassigned = await addRun('queued', { taskId: nobodys.id, createdAt: new Date(Date.now() - 1000) })
    const rightful = await addRun('queued')
    expect((await claimNextRun(env.db))?.id).toBe(rightful.id)
    for (const r of [wrongAgent, unassigned]) {
      expect(await statusOf(r.id)).toMatchObject({ status: 'cancelled', exitState: 'not started: the task is not assigned to this agent' })
    }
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

  test('100 claims at once: one winner', async () => {
    await addRun('queued')
    const claimed = await Promise.all(Array.from({ length: 100 }, () => claimNextRun(env.db)))
    expect(claimed.filter(Boolean)).toHaveLength(1)
  })
})

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000)

describe.skipIf(noDocker)('runs whose worker is gone (real DB)', () => {
  beforeEach(async () => { await env.db.delete(runs) })

  test('a silent run is claimed again as the next attempt, even long after', async () => {
    for (const silence of [61, 3 * 3600]) {
      await env.db.delete(runs)
      const lost = await addRun('running', { startedAt: ago(silence + 60), heartbeatAt: ago(silence) })
      expect(await claimNextRun(env.db)).toMatchObject({ id: lost.id, status: 'running', attempt: 2, exitState: null })
      expect(await claimNextRun(env.db)).toBeNull()
    }
  })

  test('a run with a fresh heartbeat is left alone', async () => {
    const alive = await addRun('running', { startedAt: ago(1800), heartbeatAt: ago(5) })
    expect(await claimNextRun(env.db)).toBeNull()
    expect(await statusOf(alive.id)).toMatchObject({ status: 'running', attempt: 1 })
  })

  test('the third lost attempt is the last', async () => {
    const lost = await addRun('running', { heartbeatAt: ago(61), attempt: 3 })
    expect(await claimNextRun(env.db)).toBeNull()
    expect(await statusOf(lost.id)).toMatchObject({ status: 'failed', exitState: 'error: the worker stopped during all 3 attempts' })
  })

  test('a live run past its time limit fails and is not repeated', async () => {
    const slow = await addRun('running', { startedAt: ago(2 * 3600), heartbeatAt: ago(1) })
    expect(await claimNextRun(env.db)).toBeNull()
    expect(await statusOf(slow.id)).toMatchObject({ status: 'failed', exitState: 'error: over the time limit' })
  })

  test('a paused agent\'s lost run waits instead of starting again', async () => {
    const lost = await addRun('running', { heartbeatAt: ago(61) })
    await env.db.update(agents).set({ pausedAt: new Date() }).where(eq(agents.id, agentId))
    try {
      expect(await claimNextRun(env.db)).toBeNull()
      expect(await statusOf(lost.id)).toMatchObject({ status: 'queued', attempt: 2, exitState: 'waiting: agent is paused' })
    } finally {
      await env.db.update(agents).set({ pausedAt: null }).where(eq(agents.id, agentId))
    }
  })

  test('a worker that was only cut off cannot report on the new attempt, but its spend counts', async () => {
    await addRun('queued')
    const first = await claimNextRun(env.db)
    await env.db.update(runs).set({ heartbeatAt: ago(61) })
    const second = await claimNextRun(env.db)
    expect(second).toMatchObject({ id: first!.id, attempt: 2 })
    const spent = async () => Number((await env.db.select().from(dailySpend).where(eq(dailySpend.orgId, orgId)))[0]?.spendUsd ?? 0)
    const before = await spent()
    await finishRun(env.db, first!, { tokens: { input: 1, output: 1 }, cost: 0.5, exitState: 'done: late' })
    expect(await statusOf(first!.id)).toMatchObject({ status: 'running', attempt: 2, exitState: null, costUsd: '0.000000' })
    expect(await spent() - before).toBeCloseTo(0.5)
    await env.db.delete(dailySpend)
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
    await ensureAgentPrincipal(env.db, agent)
    const [task] = await env.db.insert(tasks).values({ orgId, assigneeId: agent.id, handoff: { description: 'Customers need an export' } }).returning()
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

  test('losing the run to another worker kills this one\'s container and publishes nothing', async () => {
    rmSync(join(dir, 'killed'), { force: true })
    stubDocker(dir, { extra: `while [ ! -f '${dir}/killed' ]; do sleep 0.2; done` })
    await env.db.delete(runs)
    await addRun('queued')
    const claimed = await claimNextRun(env.db)
    const working = executeRun(env.db, claimed!)
    await Bun.sleep(500)
    await env.db.update(runs).set({ attempt: 2 }).where(eq(runs.id, claimed!.id))
    await working
    expect(readFileSync(join(dir, 'killed'), 'utf8')).toContain(`factory-run-${claimed!.id}-1`)
    expect(await statusOf(claimed!.id)).toMatchObject({ status: 'running', attempt: 2, exitState: null })
  }, 30_000)

  test('kill -9 of the worker mid-run loses nothing: the next worker finishes the run (FNFR-21)', async () => {
    rmSync(join(dir, 'killed'), { force: true })
    rmSync(join(dir, 'args'), { force: true })
    stubDocker(dir, { extra: `while [ ! -f '${dir}/killed' ]; do sleep 0.2; done` })
    await env.db.delete(runs)
    const { id } = await addRun('queued')
    const startWorker = () => Bun.spawn([process.execPath, 'workers/index.ts'], {
      cwd: join(import.meta.dir, '../..'), stdout: 'ignore', stderr: 'ignore',
      env: { ...process.env, DATABASE_URL: env.pgUrl, NATS_URL: env.natsUrl },
    })
    const until = async (done: () => Promise<boolean> | boolean) => {
      for (let i = 0; i < 100 && !(await done()); i++) await Bun.sleep(200)
      expect(await done()).toBe(true)
    }
    const first = startWorker()
    let second: ReturnType<typeof startWorker> | undefined
    try {
      await until(() => existsSync(join(dir, 'args')))
      first.kill(9)
      await first.exited
      expect(await statusOf(id)).toMatchObject({ status: 'running', attempt: 1 })
      // Stands in for the minute of silence
      await env.db.update(runs).set({ heartbeatAt: ago(61) }).where(eq(runs.id, id))
      second = startWorker()
      await until(async () => (await statusOf(id)).status === 'done')
      expect(await statusOf(id)).toMatchObject({ attempt: 2, costUsd: '0.250000', runToken: null })
      expect(readFileSync(join(dir, 'killed'), 'utf8')).toBe(`factory-run-${id}-1\n`)
    } finally {
      first.kill(9)
      second?.kill(9)
    }
  }, 60_000)

  test('a spec agent goes to the crews service and its draft waits for a person', async () => {
    await env.db.delete(runs)
    const { done, task } = await crewRun()
    expect(done).toMatchObject({ status: 'done', exitState: 'done: Card: add the export button' })
    expect(calls[0]._subject).toBe('factory.crew.spec')
    expect(calls[0].task).toMatchObject({ description: 'Customers need an export', org_name: 'Claim Org', locale: 'en' })
    expect(calls[0].signature).toBe(signCrewTask('crew-secret', calls[0].timestamp, calls[0].run_id, 'factory.crew.spec', calls[0].task))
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

  test('what another agent wrote about the task is in the next run, and read only once a run got through it (FADR-09 §3.3)', async () => {
    await env.db.delete(runs)
    const hire = async (name: string, agentRole: 'spec-agent' | 'qa-agent') => {
      const [a] = await env.db.insert(agents).values({ orgId, name, agentRole }).returning()
      await ensureAgentPrincipal(env.db, a)
      return a
    }
    const [me, qa] = [await hire('M', 'spec-agent'), await hire('Q2', 'qa-agent')]
    const [person] = await env.db.insert(principals).values({ orgId, kind: 'human', name: 'boss' }).returning()
    const [task, elsewhere] = await env.db.insert(tasks).values([
      { orgId, assigneeId: me.id, handoff: { description: 'Customers need an export' } }, { orgId, assigneeId: me.id },
    ]).returning()
    const write = async (from: string, on: string, text: string) => {
      const [thread] = await env.db.insert(agentThreads).values({ orgId, taskId: on }).returning()
      const [m] = await env.db.insert(agentMessages).values({ orgId, threadId: thread.id, taskId: on, kind: 'blocked', fromPrincipalId: from, toPrincipalId: me.id, text }).returning()
      await env.db.insert(agentMessageReceipts).values({ messageId: m.id, principalId: me.id, orgId })
      return m.id
    }
    const mine = await write(qa.id, task.id, 'the export test fails on an empty table')
    const persons = await write(person.id, task.id, 'a person wrote this') // reaches runs through the task notes instead
    const other = await write(qa.id, elsewhere.id, 'about another task')
    const unread = async () => (await env.db.select().from(agentMessageReceipts)).filter((r) => !r.ackedAt).map((r) => r.messageId)
    const once = async () => {
      await addRun('queued', { agentId: me.id, taskId: task.id })
      await executeRun(env.db, (await claimNextRun(env.db))!)
      return calls.at(-1)!.task.description
    }

    reply = () => Response.json({ detail: 'down' }, { status: 503 })
    expect(await once()).toContain('A message (blocked) from qa-agent Q2:\nthe export test fails on an empty table')
    expect(await unread()).toContain(mine) // the run failed: the next one gets it again

    reply = () => Response.json({ output: 'Card: add the export button' })
    const told = await once()
    expect(told).toContain('the export test fails on an empty table')
    expect(told).not.toContain('a person wrote this')
    expect(told).not.toContain('about another task')
    expect(await unread()).not.toContain(mine)
    expect(await unread()).toEqual(expect.arrayContaining([persons, other]))
    const [saved] = await env.db.select().from(tasks).where(eq(tasks.id, task.id))
    expect(saved.handoff).not.toHaveProperty('messages') // for the run only, never saved
  })

  test('a card task gets a read-only token for its own repository only', async () => {
    const [link] = await env.db.insert(repoLinks).values({ orgId, repo: 'acme/web', defaultBranch: 'trunk', githubInstallationId: 42 }).returning()
    const [card] = await env.db.insert(cards).values({ orgId, repoLinkId: link.id, githubNumber: 3, kind: 'issue', title: 'T', url: 'http://x/3' }).returning()
    const [task] = await env.db.insert(tasks).values({ orgId, cardId: card.id }).returning()
    const asked: unknown[] = []
    const io: GitHubIo = {
      mint: async (...args) => { asked.push(args); return 'tok' },
      fetch: async (url) => url === 'https://api.github.com/repos/acme/web/issues/3' ? Response.json({ body: 'Add an export' }) : new Response(null, { status: 404 }),
    }
    const source = await repoFor(env.db, task, io)
    expect(source).toMatchObject({ url: 'https://github.com/acme/web.git', branch: 'trunk', token: 'tok', repo: 'acme/web', card: { number: 3, body: 'Add an export' } })
    expect(asked).toEqual([[42, { repositories: ['web'], permissions: { contents: 'read', issues: 'read' } }]])
    // An agent that would see only the title does not start
    await expect(repoFor(env.db, task, { ...io, fetch: async () => new Response(null, { status: 403 }) })).rejects.toThrow('could not read issue #3 from GitHub: 403')

    // The pull request names who started the run, else who answers for the agent, and only by nickname
    const [starter] = await env.db.insert(principals).values({ orgId, kind: 'human', name: 'Real Name' }).returning()
    const run = await addRun('running', { startedBy: starter.id })
    expect((await sourceFor(env.db, run, task, agentId, io))?.person).toBe(berlinName(starter.id))
    expect((await sourceFor(env.db, { ...run, startedBy: null }, task, agentId, io))?.person).toBe(berlinName(agentId))
    expect((await sourceFor(env.db, { ...run, startedBy: null }, task, null, io))?.person).toBeUndefined()
  })
})
