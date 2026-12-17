// Spikes 001, 002 and 004 (FADR-09) over HTTP against a production build, real Postgres and NATS.
// Run: bun run build && bun test tests/integration/agent-messages.test.ts   (skipped when there is no build)
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { createApp, createRouter, defineEventHandler, toWebHandler } from 'h3'
import { connect } from '@nats-io/transport-node'
import { startTestEnv, type TestEnv } from './helpers'
import {
  activity, agents, agentMessageReceipts, agentMessages, agentThreads, approvalRequests, memberships, orgs, principals, runs, tasks,
} from '../../server/db/schema'
import { writeSession } from '../../server/utils/session'
import { issueAgentToken } from '../../server/utils/agent-token'

const ENTRY = process.env.CONSOLE_ENTRY ?? join(import.meta.dir, '../../.output/server/index.mjs')
const SECRET = 's'.repeat(40)
const PORT = 3996
const BASE = `http://localhost:${PORT}`

async function cookieFor(zitadelId: string) {
  const app = createApp().use(createRouter().get('/', defineEventHandler(async (e) => {
    await writeSession(e, SECRET, { zitadelId, email: `${zitadelId}@test.local`, name: zitadelId, expiresAt: Date.now() / 1000 + 600 })
    return 'ok'
  })))
  const res = await toWebHandler(app)(new Request('http://localhost/'))
  return res.headers.getSetCookie().at(-1)!.split(';')[0]!
}

describe.skipIf(!existsSync(ENTRY))('agent messages over HTTP', () => {
  let env: TestEnv
  let server: ReturnType<typeof Bun.spawn>
  const id: Record<string, string> = {}
  const cookie: Record<string, string> = {}
  const tok: Record<string, string> = {}

  const human = (who: string, method: string, path: string, body?: unknown) =>
    fetch(BASE + path, { method, redirect: 'manual', headers: { cookie: cookie[who]!, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
  const agent = (who: string | null, method: string, path: string, body?: unknown, token = who ? tok[who] : undefined) =>
    fetch(BASE + path, { method, redirect: 'manual', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
  const send = (who: string, body: object) => agent(who, 'POST', '/api/orgs/acme/messages', body)
  const rows = async (t: any) => (await env.db.select().from(t)).length
  const orgId = async (slug: string) => (await env.db.select().from(orgs).where(eq(orgs.slug, slug)))[0]!.id

  beforeAll(async () => {
    process.env.RUN_TOKEN_SECRET = SECRET
    env = await startTestEnv()
    const [acme, bravo] = await env.db.insert(orgs).values([{ slug: 'acme', name: 'Acme' }, { slug: 'bravo', name: 'Bravo' }]).returning()
    const person = async (who: string, org: typeof acme, role: string) => {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'human', name: who, zitadelId: who }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role: role as 'owner' })
      id[who] = p!.id
      cookie[who] = await cookieFor(who)
    }
    await person('boss', acme, 'owner'); await person('rando', acme, 'engineer'); await person('mallory', bravo, 'owner')
    const bot = async (name: string, org: typeof acme, agentRole: string, accountable: string | null, memberRole = agentRole) => {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'agent', name, agentRole: agentRole as 'qa-agent', accountableHumanId: accountable }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role: memberRole as 'qa-agent' })
      id[name] = p!.id
    }
    await bot('P', acme, 'build-agent', id.boss!); await bot('Q', acme, 'qa-agent', id.boss!); await bot('S', acme, 'review-agent', id.boss!)
    await bot('N', acme, 'spec-agent', null); await bot('V', acme, 'launch-agent', id.boss!, 'viewer'); await bot('Z', acme, 'marketing-agent', id.boss!)
    await bot('X', bravo, 'build-agent', id.mallory!)
    const mk = async (org: typeof acme, assigneeId?: string) => (await env.db.insert(tasks).values({ orgId: org!.id, assigneeId } as typeof tasks.$inferInsert).returning())[0]!.id
    id.T = await mk(acme, id.Q); id.T2 = await mk(acme); id.TB = await mk(bravo); id.T3 = await mk(acme)
    // P and S ran on T before it went to Q; P and N ran on T2
    for (const [who, role, on] of [['P', 'build-agent', ['T', 'T2']], ['S', 'review-agent', ['T']], ['N', 'spec-agent', ['T2']]] as const) {
      await env.db.insert(agents).values({ id: id[who], orgId: acme!.id, name: who, agentRole: role })
      await env.db.insert(runs).values(on.map(t => ({ orgId: acme!.id, taskId: id[t]!, agentId: id[who]!, model: 'm', status: 'done' as const })))
    }
    server = Bun.spawn(['node', ENTRY], {
      env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production', DATABASE_URL: env.pgUrl, SESSION_SECRET: SECRET, RUN_TOKEN_SECRET: SECRET, NATS_URL: env.natsUrl },
      stdout: 'ignore', stderr: 'inherit',
    })
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${BASE}/api/health`).then(r => r.ok, () => false)) return
      await Bun.sleep(200)
    }
    throw new Error('server did not start')
  }, 120_000)

  afterAll(async () => { server?.kill(); await env?.stop() })

  describe('001 agent token auth', () => {
    test('the accountable person mints a token for an agent, and it is logged', async () => {
      for (const a of ['P', 'Q', 'S', 'V', 'Z']) {
        const res = await human('boss', 'POST', '/api/orgs/acme/agent-tokens', { agentPrincipalId: id[a] })
        expect(res.status).toBe(200)
        const body = await res.json() as { token: string; exp: number; sessionId: string }
        expect(body.exp).toBeGreaterThan(Date.now() / 1000)
        tok[a] = body.token
      }
      const logged = (await env.db.select().from(activity).where(eq(activity.action, 'agent.token.issued')))
      expect(logged.length).toBe(5)
      expect(logged[0]!.actorId).toBe(id.boss!)
      expect(JSON.stringify(logged[0]!.detail)).not.toContain(tok.P!)
    })
    test('minting is refused for the wrong person, a human, another org and no session', async () => {
      const mint = (who: string, target: string) => human(who, 'POST', '/api/orgs/acme/agent-tokens', { agentPrincipalId: id[target] })
      expect((await mint('rando', 'P')).status).toBe(403)
      expect((await mint('boss', 'boss')).status).toBe(422)
      expect((await mint('boss', 'X')).status).toBe(404)
      expect((await mint('mallory', 'P')).status).toBe(404)
      expect((await mint('boss', 'N')).status).toBe(403) // N has no accountable human
      expect((await fetch(BASE + '/api/orgs/acme/agent-tokens', { method: 'POST', redirect: 'manual' })).status).toBe(302)
    })
    test('the token acts as the agent in its own org', async () => {
      const res = await agent('P', 'GET', '/api/orgs/acme/messages/unread')
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ messages: [] })
    })
    test('another org, an expired token, a tampered token and a person on the agent route are refused', async () => {
      expect((await agent('P', 'GET', '/api/orgs/bravo/messages/unread')).status).toBe(404)
      expect((await agent(null, 'GET', '/api/orgs/acme/messages/unread', undefined, issueAgentToken(await orgId('acme'), id.P!, -5).token)).status).toBe(401)
      const [h, , sig] = tok.P!.split('.')
      const forged = Buffer.from(JSON.stringify({ typ: 'agent', orgId: await orgId('bravo'), principalId: id.X, sessionId: 'x', exp: 9e9 })).toString('base64url')
      expect((await agent(null, 'GET', '/api/orgs/bravo/messages/unread', undefined, `${h}.${forged}.${sig}`)).status).toBe(401)
      expect((await agent(null, 'GET', '/api/orgs/acme/messages/unread', undefined, 'garbage')).status).toBe(401)
      expect((await human('boss', 'GET', '/api/orgs/acme/messages/unread')).status).toBe(401) // a person is not an agent
    })
    test('a bearer token is ignored outside /messages: the cookie path applies and sends to login', async () => {
      const res = await agent('P', 'GET', '/api/orgs/acme/agents')
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toBe('/api/auth/login')
    })
    test('removing the agent from the org stops its token at once', async () => {
      const mint = await (await human('boss', 'POST', '/api/orgs/acme/agent-tokens', { agentPrincipalId: id.Z })).json() as { token: string }
      expect((await agent(null, 'GET', '/api/orgs/acme/messages/unread', undefined, mint.token)).status).toBe(200)
      await env.db.delete(memberships).where(eq(memberships.principalId, id.Z!))
      expect((await agent(null, 'GET', '/api/orgs/acme/messages/unread', undefined, mint.token)).status).toBe(404)
    })
  })

  describe('002 send, record, nudge', () => {
    let threadId = ''
    test('an ask is recorded in one transaction and the nudge carries IDs only', async () => {
      const nc = await connect({ servers: env.natsUrl })
      const sub = nc.subscribe(`factory.agent.msg.${await orgId('acme')}.${id.Q}`, { max: 1 })
      await nc.flush()
      const before = { m: await rows(agentMessages), r: await rows(agentMessageReceipts), a: (await env.db.select().from(activity).where(eq(activity.action, 'agent.message'))).length }
      const res = await send('P', { kind: 'ask', to: { principalId: id.Q }, taskId: id.T, text: 'is the fixture flaky? @alice', links: ['https://a.example/x'], clientMessageId: 'c1' })
      expect(res.status).toBe(200)
      const out = await res.json() as { message: { id: string; threadId: string }; duplicate: boolean; github: string; nudge: string }
      threadId = out.message.threadId
      expect(out.duplicate).toBe(false)
      expect(out.github).toBe('skipped') // the test task has no GitHub issue; the comment path is unit-tested only
      expect(out.nudge).toBe('published')
      expect(await rows(agentMessages)).toBe(before.m + 1)
      expect(await rows(agentMessageReceipts)).toBe(before.r + 1)
      expect((await env.db.select().from(activity).where(eq(activity.action, 'agent.message'))).length).toBe(before.a + 1)
      const nudge = await Promise.race([(async () => { for await (const m of sub) return new TextDecoder().decode(m.data) })(), Bun.sleep(3000).then(() => null)])
      await nc.drain()
      expect(nudge).not.toBeNull()
      expect(Object.keys(JSON.parse(nudge!)).sort()).toEqual(['messageId', 'taskId', 'threadId'])
      expect(nudge).not.toContain('flaky')
    })
    test('a retry with the same clientMessageId creates nothing', async () => {
      const before = await rows(agentMessages)
      const res = await send('P', { kind: 'ask', to: { principalId: id.Q }, taskId: id.T, text: 'is the fixture flaky? @alice', clientMessageId: 'c1' })
      expect(((await res.json()) as { duplicate: boolean }).duplicate).toBe(true)
      expect(await rows(agentMessages)).toBe(before)
    })
    test("another org's thread, another task's thread and another org's recipient are 404", async () => {
      const [other] = await env.db.insert(agentThreads).values({ orgId: await orgId('bravo'), taskId: id.TB! }).returning()
      const [onT2] = await env.db.insert(agentThreads).values({ orgId: await orgId('acme'), taskId: id.T2! }).returning()
      expect((await send('P', { kind: 'ask', to: { principalId: id.Q }, threadId: other!.id, text: 'x' })).status).toBe(404)
      expect((await send('P', { kind: 'ask', to: { principalId: id.Q }, threadId: onT2!.id, taskId: id.T, text: 'x' })).status).toBe(404)
      expect((await send('P', { kind: 'ask', to: { principalId: id.X }, taskId: id.T, text: 'x' })).status).toBe(404)
      expect((await send('P', { kind: 'ask', to: { principalId: id.Q }, taskId: id.TB, text: 'x' })).status).toBe(404)
    })
    test('limits: size, links and the handoff kind are 422', async () => {
      const bad = async (x: object) => (await send('P', { kind: 'ask', to: { principalId: id.Q }, taskId: id.T, text: 'x', ...x })).status
      expect(await bad({ text: 'x'.repeat(4001) })).toBe(422)
      expect(await bad({ links: Array(6).fill('https://a.example/x') })).toBe(422)
      expect(await bad({ links: ['http://a.example/x'] })).toBe(422)
      expect(await bad({ kind: 'handoff' })).toBe(422)
    })
    test('a sender whose membership is not an agent role is refused and logged (FNFR-95 row)', async () => {
      expect((await send('V', { kind: 'ask', to: { principalId: id.Q }, taskId: id.T, text: 'x' })).status).toBe(403)
      expect((await env.db.select().from(activity).where(eq(activity.action, 'agent.message.refused'))).length).toBe(1)
    })
    test("an agent cannot write about a task it never had, and the try is logged (FNFR-95)", async () => {
      const before = await rows(agentMessages)
      expect((await send('P', { kind: 'ask', to: { principalId: id.boss }, taskId: id.T3, text: 'x' })).status).toBe(403)
      expect(await rows(agentMessages)).toBe(before)
      const refused = await env.db.select().from(activity).where(eq(activity.action, 'agent.message.refused'))
      expect(refused.map(r => r.detail)).toContainEqual({ taskId: id.T3, reason: 'not its task' })
    })
    test('the seventh agent-only exchange stops the thread and asks the accountable person', async () => {
      for (let i = 2; i <= 6; i++) expect((await send('P', { kind: 'answer', to: { principalId: id.Q }, threadId, text: `n${i}` })).status).toBe(200)
      expect((await env.db.select().from(agentThreads).where(eq(agentThreads.id, threadId)))[0]!.agentExchanges).toBe(6)
      const seventh = await send('P', { kind: 'answer', to: { principalId: id.Q }, threadId, text: 'n7' })
      expect(seventh.status).toBe(409)
      expect((await env.db.select().from(agentThreads).where(eq(agentThreads.id, threadId)))[0]!.stoppedAt).not.toBeNull()
      const asks = await env.db.select().from(approvalRequests).where(eq(approvalRequests.kind, 'agent-ask'))
      expect(asks.length).toBe(1)
      expect(asks[0]!.assigneeId).toBe(id.boss!)
      expect(asks[0]!.requestedBy).toBe(id.P!)
      expect((asks[0]!.payload as { threadId: string }).threadId).toBe(threadId)
      expect((await send('P', { kind: 'answer', to: { principalId: id.Q }, threadId, text: 'n8' })).status).toBe(409)
      expect(await rows(agentMessages)).toBe(6)
    })
    test('the 31st message from one agent in a minute is 429 and logged', async () => {
      for (let i = 0; i < 30; i++) expect((await send('S', { kind: 'ask', to: { principalId: id.Q }, taskId: id.T, text: `m${i}` })).status).toBe(200)
      expect((await send('S', { kind: 'ask', to: { principalId: id.Q }, taskId: id.T, text: 'm31' })).status).toBe(429)
      expect((await env.db.select().from(activity).where(eq(activity.action, 'agent.message.rate_limited'))).length).toBe(1)
    })
  })

  describe('004 role addressing and the needs-you item', () => {
    test('a role goes to the task assignee when it holds that role, with no needs-you item', async () => {
      const asks = await rows(approvalRequests)
      const res = await send('Z', { kind: 'ask', to: { role: 'qa-agent' }, taskId: id.T, text: 'role route' })
      expect(res.status).toBe(404) // Z left the org in spike 001: a removed agent cannot send
      const ok = await (await send('P', { kind: 'blocked', to: { role: 'qa-agent' }, taskId: id.T, text: 'blocked on you' })).json() as { message: { toPrincipalId: string } }
      expect(ok.message.toPrincipalId).toBe(id.Q!)
      expect(await rows(approvalRequests)).toBe(asks)
    })
    test("without an assignee holding the role, the sender's accountable person gets an agent-ask item in the inbox", async () => {
      const res = await send('P', { kind: 'ask', to: { role: 'qa-agent' }, taskId: id.T2, text: 'nobody holds qa on this task' })
      expect(res.status).toBe(200)
      expect(((await res.json()) as { message: { toPrincipalId: string } }).message.toPrincipalId).toBe(id.boss!)
      const inbox = await (await human('boss', 'GET', '/api/me/inbox')).json() as Array<{ kind: string; kindLabel: string; payload: { text: string } }>
      const item = inbox.find(i => i.kind === 'agent-ask' && i.payload.text === 'nobody holds qa on this task')
      expect(item?.kindLabel).toBe('Agent question')
      expect(((await (await human('rando', 'GET', '/api/me/inbox')).json()) as unknown[]).length).toBe(0) // only the right person sees it
    })
    test('a sender with no accountable person gets 422 and nothing is recorded', async () => {
      const n = issueAgentToken(await orgId('acme'), id.N!).token
      const before = await rows(agentMessages)
      expect((await agent(null, 'POST', '/api/orgs/acme/messages', { kind: 'ask', to: { role: 'qa-agent' }, taskId: id.T2, text: 'x' }, n)).status).toBe(422)
      expect(await rows(agentMessages)).toBe(before)
    })
    test('an ask to a person is an agent-ask item; an answer to a person is only recorded', async () => {
      const asks = await rows(approvalRequests)
      expect((await send('P', { kind: 'ask', to: { principalId: id.boss }, taskId: id.T2, text: 'decide' })).status).toBe(200)
      expect(await rows(approvalRequests)).toBe(asks + 1)
      expect((await send('P', { kind: 'answer', to: { principalId: id.boss }, taskId: id.T2, text: 'fyi' })).status).toBe(200)
      expect(await rows(approvalRequests)).toBe(asks + 1)
    })
    test("unread is the recipient's own, oldest first; ack changes only its own receipts", async () => {
      const unread = await (await agent('Q', 'GET', '/api/orgs/acme/messages/unread')).json() as { messages: Array<{ id: string; text: string; fromRole: string; links: string[] }> }
      expect(unread.messages.length).toBe(20) // capped at 20; Q has more waiting
      expect(unread.messages[0]!.text).toBe('is the fixture flaky? @alice')
      expect(unread.messages[0]!.fromRole).toBe('build-agent')
      expect(unread.messages[0]!.links).toEqual(['https://a.example/x'])
      const ids = unread.messages.map(m => m.id)
      expect(((await (await agent('P', 'POST', '/api/orgs/acme/messages/ack', { ids })).json()) as { acked: number }).acked).toBe(0) // P cannot ack Q's messages
      expect(((await (await agent('Q', 'POST', '/api/orgs/acme/messages/ack', { ids })).json()) as { acked: number }).acked).toBe(20)
      const next = await (await agent('Q', 'GET', '/api/orgs/acme/messages/unread')).json() as { messages: unknown[] }
      expect(next.messages.length).toBeGreaterThan(0)
      expect(next.messages.length).toBeLessThanOrEqual(20)
      expect(((await (await agent('Q', 'POST', '/api/orgs/acme/messages/ack', { ids })).json()) as { acked: number }).acked).toBe(0) // idempotent
    })
    test('an agent can answer the sender by the id it received, though the sender is not the assignee', async () => {
      const mine = await (await agent('Q', 'GET', '/api/orgs/acme/messages/unread')).json() as { messages: Array<{ fromPrincipalId: string; threadId: string }> }
      const { fromPrincipalId: sender, threadId } = mine.messages[0]!
      expect(sender).toBeString()
      const [name] = Object.entries(id).find(([, v]) => v === sender)!
      const res = await send('Q', { kind: 'answer', to: { principalId: sender }, threadId, text: 'yes, flaky' })
      expect(((await res.json()) as { message: { toPrincipalId: string } }).message.toPrincipalId).toBe(sender)
      const theirs = await (await agent(name, 'GET', '/api/orgs/acme/messages/unread')).json() as { messages: Array<{ text: string }> }
      expect(theirs.messages.map(m => m.text)).toContain('yes, flaky')
    })
    test('a person answers a stopped thread: the agent gets the answer and the agents may go on', async () => {
      const asks = await env.db.select().from(approvalRequests).where(eq(approvalRequests.kind, 'agent-ask'))
      const ask = asks.find(a => (a.payload as { reason?: string }).reason === 'thread-cap')!
      const { threadId } = ask.payload as { threadId: string }
      const page = await (await human('boss', 'GET', `/api/orgs/acme/approvals/${ask.id}`)).json() as { thread: Array<{ from: string; text: string }> }
      expect(page.thread.at(-1)).toEqual({ from: 'P', kind: 'answer', text: 'n6' } as never)

      const decide = (who: string, body: object) => human(who, 'POST', `/api/me/approvals/${ask.id}/decide`, body)
      expect((await decide('rando', { decision: 'answered', reason: 'me first' })).status).toBe(404) // not asked
      expect((await decide('boss', { decision: 'answered', reason: '  ' })).status).toBe(400)
      expect((await decide('boss', { decision: 'approved' })).status).toBe(422)
      expect(await (await decide('boss', { decision: 'answered', reason: 'Use Firefox' })).json()).toEqual({ ok: true, decision: 'answered', resumed: false })
      expect((await decide('boss', { decision: 'answered', reason: 'twice' })).status).toBe(409)

      const [thread] = await env.db.select().from(agentThreads).where(eq(agentThreads.id, threadId))
      expect(thread).toMatchObject({ stoppedAt: null, agentExchanges: 0 })
      const unread = await (await agent('P', 'GET', '/api/orgs/acme/messages/unread')).json() as { messages: Array<{ text: string; kind: string; fromPrincipalId: string }> }
      expect(unread.messages).toContainEqual(expect.objectContaining({ text: 'Use Firefox', kind: 'answer', fromPrincipalId: id.boss, fromRole: 'person' }))
    })
    test('only a question can be answered', async () => {
      const [other] = await env.db.insert(approvalRequests).values({ orgId: await orgId('acme'), kind: 'launch-review', requestedBy: id.P!, assigneeId: id.boss!, payload: { pr_url: 'https://x.example' } }).returning()
      expect((await human('boss', 'POST', `/api/me/approvals/${other!.id}/decide`, { decision: 'answered', reason: 'x' })).status).toBe(422)
    })
  })
})
