// HTTP authorization matrix against a production build (dev mock login is compiled out there).
// Run: bun run build && bun test tests/integration/authz.test.ts   (skipped when there is no build)
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { cookieFor, ENTRY, SECRET, startConsole, startTestEnv, type TestEnv } from './helpers'
import { activity, agents, approvalRequests, memberships, orgs, principals, tasks } from '../../server/db/schema'

const ROUTES = join(import.meta.dir, '../../server/api/orgs/[slug]')
const PORT = 3997
const BASE = `http://localhost:${PORT}`

function routes() {
  return (readdirSync(ROUTES, { recursive: true }) as string[]).filter(f => f.endsWith('.ts')).map((f) => {
    const [, path, method] = /^(.*)\.(get|post|patch|delete)\.ts$/.exec(f)!
    const url = path!.replace(/(^|\/)index$/, '').replace('[id]', '00000000-0000-0000-0000-000000000000')
    return { method: method!.toUpperCase(), path: url }
  })
}

describe.skipIf(!existsSync(ENTRY))('authorization over HTTP', () => {
  let env: TestEnv
  let server: { kill: () => void }
  const c: Record<string, string> = {}
  const ids: Record<string, string> = {}

  const call = (who: string | null, method: string, path: string, body?: unknown) =>
    fetch(BASE + path, {
      method, redirect: 'manual',
      headers: { ...(who ? { cookie: c[who] ?? who } : {}), 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    })

  beforeAll(async () => {
    env = await startTestEnv()
    const [a, b] = await env.db.insert(orgs).values([{ slug: 'acme', name: 'Acme' }, { slug: 'bravo', name: 'Bravo' }]).returning()
    for (const [who, org, role] of [['owner', a!, 'owner'], ['eng', a!, 'engineer'], ['viewer', a!, 'viewer'], ['mkt', a!, 'marketing'], ['mallory', b!, 'owner']] as const) {
      const [p] = await env.db.insert(principals).values({ orgId: org.id, kind: 'human', name: who, zitadelId: who }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org.id, role })
      ids[who] = p!.id
      c[who] = await cookieFor(who)
    }
    const [agentB] = await env.db.insert(agents).values({ orgId: b!.id, name: 'b-bot', agentRole: 'build-agent' }).returning()
    const [taskB] = await env.db.insert(tasks).values({ orgId: b!.id } as typeof tasks.$inferInsert).returning()
    const [apB] = await env.db.insert(approvalRequests).values({
      orgId: b!.id, kind: 'spec-approval', requestedBy: ids.mallory!, assigneeId: ids.mallory!,
    }).returning()
    Object.assign(ids, { agentB: agentB!.id, taskB: taskB!.id, approvalB: apB!.id })
    server = await startConsole(env, PORT)
  }, 120_000)

  afterAll(async () => { server?.kill(); await env?.stop() })

  test('no cookie, a forged cookie and a wrong-secret cookie are sent to login', async () => {
    const forged = 'session=' + Buffer.from(JSON.stringify({ zitadelId: 'owner', principalId: ids.owner, expiresAt: 9e9 })).toString('base64')
    for (const who of [null, forged, await cookieFor('owner', 'w'.repeat(40))]) {
      const res = await call(who, 'GET', '/api/orgs/acme/agents')
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toBe('/api/auth/login')
    }
  })

  test('an outsider gets 404 on every org route', async () => {
    const all = routes()
    expect(all.length).toBeGreaterThan(30)
    for (const r of all) {
      const res = await call('mallory', r.method, `/api/orgs/acme/${r.path}`)
      expect(`${r.method} ${r.path} ${res.status}`).toBe(`${r.method} ${r.path} 404`)
    }
  })

  test('path spelling tricks leak nothing', async () => {
    for (const path of ['//api/orgs/acme/agents', '/api//orgs/acme/agents', '/API/orgs/acme/agents', '/api/orgs/acme//agents', '/api/%6Frgs/acme/agents', '/api/orgs/bravo/../acme/agents']) {
      const res = await call('mallory', 'GET', path)
      const text = await res.text()
      expect(`${path} ${res.status !== 200 || !text.trim().startsWith('[')}`).toBe(`${path} true`)
    }
  })

  test('a viewer reads but never writes', async () => {
    expect((await call('viewer', 'GET', '/api/orgs/acme/agents')).status).toBe(200)
    for (const r of routes().filter(r => r.method !== 'GET')) {
      const res = await call('viewer', r.method, `/api/orgs/acme/${r.path}`)
      expect(`${r.method} ${r.path} ${res.status}`).toBe(`${r.method} ${r.path} 403`)
    }
  })

  test('members can read every list route', async () => {
    for (const path of ['agents', 'approvals', 'budgets', 'cards', 'lessons', 'repos', 'routines', 'runs', 'runs/stats', 'settings', 'spend/today', 'tasks']) {
      const res = await call('eng', 'GET', `/api/orgs/acme/${path}`)
      expect(`${path} ${res.status} ${(await res.text()).includes('_degraded')}`).toBe(`${path} 200 false`)
    }
    const mine = await (await call('eng', 'GET', '/api/orgs')).json() as Array<{ slug: string }>
    expect(mine.map(o => o.slug)).toEqual(['acme'])
  })

  test('owner-only actions refuse an engineer', async () => {
    const repo = { repo: 'x/y', githubInstallationId: 1 }
    expect((await call('eng', 'POST', '/api/orgs/acme/repos', repo)).status).toBe(403)
    expect((await call('eng', 'POST', '/api/orgs/acme/pause')).status).toBe(403)
    expect((await call('owner', 'POST', '/api/orgs/acme/repos', repo)).status).toBe(200)
  })

  test('the owner and engineers manage budgets; every change is on the record (D1)', async () => {
    const made = await call('eng', 'POST', '/api/orgs/acme/budgets', { scope: 'org', limitUsd: 10 })
    expect(made.status).toBe(200)
    const { id } = await made.json() as { id: string }
    const raise = (who: string, body: object, org = 'acme') => call(who, 'PATCH', `/api/orgs/${org}/budgets/${id}`, body)
    expect((await raise('mkt', { limitUsd: 99 })).status).toBe(403)
    expect((await call('mkt', 'POST', '/api/orgs/acme/budgets', { scope: 'org', limitUsd: 10 })).status).toBe(403)
    expect((await raise('mallory', { limitUsd: 99 }, 'bravo')).status).toBe(404)
    expect((await raise('eng', { limitUsd: 0 })).status).toBe(422)
    expect(await (await raise('eng', { limitUsd: 25 })).json()).toMatchObject({ limitUsd: '25.0000', warningThresholdPct: 80 })
    const log = await env.db.select().from(activity).where(eq(activity.action, 'budget.changed'))
    expect(log).toMatchObject([{ actorId: ids.eng, targetId: id, detail: { before: { limitUsd: '10.0000' }, after: { limitUsd: '25.0000' } } }])
    expect((await call('owner', 'POST', '/api/orgs/acme/budgets', { scope: 'agent', limitUsd: 1 })).status).toBe(422)
  })

  test("another org's ids are refused", async () => {
    const approval = (extra: object) => call('eng', 'POST', '/api/orgs/acme/approvals', { kind: 'spec-approval', assigneeId: ids.owner, ...extra })
    expect((await approval({ assigneeId: ids.mallory })).status).toBe(422)
    expect((await approval({ taskId: ids.taskB })).status).toBe(422)
    expect((await call('owner', 'POST', '/api/orgs/acme/budgets', { scope: 'agent', agentId: ids.agentB, limitUsd: 1 })).status).toBe(422)
    expect((await call('eng', 'POST', '/api/orgs/acme/routines', { name: 'x', kind: 'cron', cronExpr: '0 9 * * 1', agentId: ids.agentB })).status).toBe(422)
    expect((await call('eng', 'POST', '/api/orgs/acme/routines', { name: 'x', kind: 'cron', cronExpr: 'daily' })).status).toBe(422)
    expect((await call('owner', 'POST', `/api/me/approvals/${ids.approvalB}/decide`, { decision: 'approved' })).status).toBe(404)
    expect((await approval({})).status).toBe(200)
  })

  test('duplicates are a 409 and never echo the query', async () => {
    const org = await call('eng', 'POST', '/api/orgs', { slug: 'bravo', name: 'Again' })
    expect(org.status).toBe(409)
    expect(await org.text()).not.toContain('insert into')
    const repo = { repo: 'x/dup', githubInstallationId: 1 }
    expect((await call('owner', 'POST', '/api/orgs/acme/repos', repo)).status).toBe(200)
    expect((await call('owner', 'POST', '/api/orgs/acme/repos', repo)).status).toBe(409)
  })

  test('creating an org makes the same person its owner', async () => {
    expect((await call('eng', 'POST', '/api/orgs', { slug: 'charlie', name: 'Charlie' })).status).toBe(200)
    expect((await call('eng', 'GET', '/api/orgs/charlie/agents')).status).toBe(200)
    expect((await call('mallory', 'GET', '/api/orgs/charlie/agents')).status).toBe(404)
  })
})
