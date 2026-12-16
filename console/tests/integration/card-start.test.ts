// Start on a card, run reasons and the needs-you list, over HTTP against a production build.
// Run: bun run build && bun test tests/integration/card-start.test.ts   (skipped when there is no build)
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { and, eq } from 'drizzle-orm'
import { cookieFor, ENTRY, startConsole, startTestEnv, type TestEnv } from './helpers'
import { berlinName } from '../../shared/nickname'
import { agents, cards, memberships, orgs, principals, repoLinks, runs, tasks } from '../../server/db/schema'

const PORT = 3998
const BASE = `http://localhost:${PORT}`

describe.skipIf(!existsSync(ENTRY))('card start, run reasons, needs-you', () => {
  let env: TestEnv
  let server: { kill: () => void }
  let cookie = ''
  const id: Record<string, string> = {}

  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${BASE}/api/orgs/acme/${path}`, {
      method, redirect: 'manual', headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const start = (card: string, agent: string) => call('POST', `cards/${id[card]}/start`, { agentId: id[agent] })
  const runsOf = (taskId: string) => env.db.select().from(runs).where(eq(runs.taskId, taskId))
  const tasksOf = (card: string) => env.db.select().from(tasks).where(eq(tasks.cardId, id[card]!))

  async function seedOrg(slug: string, p: string) {
    const [org] = await env.db.insert(orgs).values({ slug, name: slug }).returning()
    const [repo] = await env.db.insert(repoLinks).values({ orgId: org!.id, repo: `example/${slug}`, githubInstallationId: 1 }).returning()
    const card = async (key: string, n: number, kind: 'issue' | 'pr', status: string) => {
      const [c] = await env.db.insert(cards).values({
        orgId: org!.id, repoLinkId: repo!.id, githubNumber: n, kind, status, title: `${p}${key}`, url: `https://github.com/example/${slug}/issues/${n}`,
      }).returning()
      id[`${p}${key}`] = c!.id
    }
    await card('open', 1, 'issue', 'open')
    await card('again', 2, 'issue', 'open')
    await card('race', 3, 'issue', 'open')
    await card('pr', 4, 'pr', 'open')
    await card('closed', 5, 'issue', 'closed')
    const agent = async (key: string, pausedAt: Date | null = null) => {
      const [a] = await env.db.insert(agents).values({ orgId: org!.id, name: key, agentRole: 'build-agent', pausedAt }).returning()
      id[`${p}${key}`] = a!.id
    }
    await agent('builder')
    await agent('paused', new Date())
    return org!.id
  }

  beforeAll(async () => {
    env = await startTestEnv()
    id.org = await seedOrg('acme', '')
    id.otherOrg = await seedOrg('bravo', 'b-')
    const [owner] = await env.db.insert(principals).values({ orgId: id.org, kind: 'human', name: 'o', zitadelId: 'owner' }).returning()
    id.owner = owner!.id
    await env.db.insert(memberships).values({ principalId: owner!.id, orgId: id.org, role: 'owner' })
    await env.db.insert(tasks).values({ orgId: id.otherOrg, status: 'needs-you' })
    cookie = await cookieFor('owner')
    server = await startConsole(env, PORT)
  }, 120_000)

  afterAll(async () => { server?.kill(); await env?.stop() })

  test('start creates the task and queues a run; the agent joins under its own role', async () => {
    const res = await start('open', 'builder')
    expect(res.status).toBe(200)
    const { taskId } = await res.json() as { taskId: string }
    expect(await tasksOf('open')).toMatchObject([{ id: taskId, assigneeId: id.builder, status: 'pending' }])
    expect(await runsOf(taskId)).toMatchObject([{ status: 'queued', agentId: id.builder, model: 'claude-sonnet-4-6', startedBy: id.owner }])
    const member = await env.db.select().from(memberships).where(and(eq(memberships.principalId, id.builder!), eq(memberships.orgId, id.org!)))
    expect(member).toMatchObject([{ role: 'build-agent' }])
  })

  test('a card with a live run does not start twice', async () => {
    expect((await start('open', 'builder')).status).toBe(409)
    expect(await tasksOf('open')).toHaveLength(1)
  })

  test('two clicks at once queue one run', async () => {
    const both = await Promise.all([start('race', 'builder'), start('race', 'builder')])
    expect(both.map(r => r.status).sort()).toEqual([200, 409])
    const [task, ...rest] = await tasksOf('race')
    expect(rest).toEqual([])
    expect(await runsOf(task!.id)).toHaveLength(1)
  })

  test('after a failed run the same task is used again, and the list says why it failed', async () => {
    const first = await (await start('again', 'builder')).json() as { taskId: string }
    await env.db.update(runs).set({ status: 'failed', exitState: 'error: no such image' }).where(eq(runs.taskId, first.taskId))
    const second = await (await start('again', 'builder')).json() as { taskId: string }
    expect(second.taskId).toBe(first.taskId)
    expect(await runsOf(first.taskId)).toHaveLength(2)
    const list = await (await call('GET', 'runs')).json() as Array<{ exitState: string | null }>
    expect(list.map(r => r.exitState)).toContain('error: no such image')
  })

  test('what may not start creates nothing', async () => {
    const refused: Array<[string, string, number]> = [
      ['pr', 'builder', 422], ['closed', 'builder', 422], ['b-open', 'builder', 404],
    ]
    for (const [card, agent, status] of refused) expect(`${card} ${agent} ${(await start(card, agent)).status}`).toBe(`${card} ${agent} ${status}`)
    expect(await tasksOf('pr')).toEqual([])
    expect(await tasksOf('closed')).toEqual([])
    expect(await tasksOf('b-open')).toEqual([])
  })

  test('a paused agent or another org\'s agent starts nothing', async () => {
    await env.db.update(runs).set({ status: 'done' }).where(eq(runs.orgId, id.org!))
    const before = (await env.db.select().from(runs)).length
    expect((await start('open', 'paused')).status).toBe(409)
    expect((await start('open', 'b-builder')).status).toBe(404)
    expect((await env.db.select().from(runs)).length).toBe(before)
  })

  test('needs-you lists this org\'s waiting tasks with their card', async () => {
    const [task] = await tasksOf('open')
    await env.db.update(tasks).set({ status: 'needs-you', handoff: { evidence: 'a draft', left: 'review it' } }).where(eq(tasks.id, task!.id))
    const list = await (await call('GET', 'tasks?status=needs-you')).json() as unknown[]
    expect(list).toMatchObject([{ id: task!.id, cardTitle: 'open', cardNumber: 1, handoff: { left: 'review it' } }])
    expect(list).toHaveLength(1)
  })

  const hire = async (body: object) => call('POST', 'agents', { agentRole: 'qa-agent', ...body })

  test('a hired agent is a member under its role, and the person hiring answers for it', async () => {
    const hired = await (await hire({ name: 'fresh' })).json() as { id: string }
    id.fresh = hired.id
    expect(await env.db.select().from(principals).where(eq(principals.id, hired.id)))
      .toMatchObject([{ kind: 'agent', agentRole: 'qa-agent', accountableHumanId: id.owner }])
    expect(await env.db.select().from(memberships).where(eq(memberships.principalId, hired.id))).toMatchObject([{ role: 'qa-agent' }])
    expect((await hire({ name: 'x', accountableHumanId: id.builder })).status).toBe(422) // an agent answers for nobody
    expect((await hire({ name: 'x', budgetDailyUsd: 5 })).status).toBe(422) // limits live under Budgets, not here
  })

  test('giving a task to another agent stops the first one', async () => {
    const [task] = await env.db.insert(tasks).values({ orgId: id.org! }).returning()
    const assign = (who: string) => call('POST', `tasks/${task!.id}/assign`, { assigneeId: id[who] })
    expect((await assign('builder')).status).toBe(200)
    await env.db.update(runs).set({ status: 'running' }).where(eq(runs.taskId, task!.id))
    expect((await assign('fresh')).status).toBe(200)
    const state = Object.fromEntries((await runsOf(task!.id)).map(r => [r.agentId, r.status]))
    expect(state).toEqual({ [id.builder!]: 'cancelled', [id.fresh!]: 'queued' })
    expect((await assign('paused')).status).toBe(409)
    expect((await assign('b-builder')).status).toBe(422)
    // An agent in a person's own environment is a member without a roster entry (FADR-09): assignable, no run
    const [local] = await env.db.insert(principals).values({ orgId: id.org!, kind: 'agent', name: 'local', agentRole: 'qa-agent' }).returning()
    id.local = local!.id
    await env.db.insert(memberships).values({ principalId: local!.id, orgId: id.org!, role: 'qa-agent' })
    expect((await assign('local')).status).toBe(200)
    expect((await runsOf(task!.id)).map(r => r.status)).toEqual(['cancelled', 'cancelled'])
    const list = await (await call('GET', 'runs')).json() as Array<{ personName: string; personNickname: string }>
    expect(list[0]).toMatchObject({ personName: 'o', personNickname: berlinName(id.owner!) })
  })

  test('a retired agent loses its membership', async () => {
    expect((await call('DELETE', `agents/${id.fresh}`)).status).toBe(200)
    expect(await env.db.select().from(memberships).where(eq(memberships.principalId, id.fresh!))).toEqual([])
  })

  test('assign queues a run for an agent', async () => {
    const [task] = await env.db.insert(tasks).values({ orgId: id.org! }).returning()
    expect((await call('POST', `tasks/${task!.id}/assign`, { assigneeId: id.builder })).status).toBe(200)
    expect(await runsOf(task!.id)).toMatchObject([{ status: 'queued', agentId: id.builder }])
  })
})
