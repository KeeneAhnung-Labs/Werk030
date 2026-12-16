// Start on a card, run reasons and the needs-you list, over HTTP against a production build.
// Run: bun run build && bun test tests/integration/card-start.test.ts   (skipped when there is no build)
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { and, eq } from 'drizzle-orm'
import { cookieFor, ENTRY, startConsole, startTestEnv, type TestEnv } from './helpers'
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
    await env.db.insert(memberships).values({ principalId: owner!.id, orgId: id.org, role: 'owner' })
    await env.db.insert(tasks).values({ orgId: id.otherOrg, status: 'needs-you' })
    cookie = await cookieFor('owner')
    server = await startConsole(env, PORT)
  }, 120_000)

  afterAll(async () => { server?.kill(); await env?.stop() })

  test('start creates the task and queues a run; the agent gets no membership', async () => {
    const res = await start('open', 'builder')
    expect(res.status).toBe(200)
    const { taskId } = await res.json() as { taskId: string }
    expect(await tasksOf('open')).toMatchObject([{ id: taskId, assigneeId: id.builder, status: 'pending' }])
    expect(await runsOf(taskId)).toMatchObject([{ status: 'queued', agentId: id.builder, model: 'claude-sonnet-4-6' }])
    const member = await env.db.select().from(memberships).where(and(eq(memberships.principalId, id.builder!), eq(memberships.orgId, id.org!)))
    expect(member).toEqual([])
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

  test('assign still queues a run for an agent that is a member', async () => {
    await env.db.insert(memberships).values({ principalId: id.builder!, orgId: id.org!, role: 'build-agent' })
    const [task] = await env.db.insert(tasks).values({ orgId: id.org! }).returning()
    expect((await call('POST', `tasks/${task!.id}/assign`, { assigneeId: id.builder })).status).toBe(200)
    expect(await runsOf(task!.id)).toMatchObject([{ status: 'queued', agentId: id.builder }])
  })
})
