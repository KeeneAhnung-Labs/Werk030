// Pure parts of FADR-09 (spikes 001, 002, 004): tokens, limits, mentions, rate window, path guard, loop cap.
import { beforeAll, describe, expect, test } from 'bun:test'
import { signToken, verifyToken } from '../shared/token'
import { issueRunToken, verifyRunToken } from '../workers/run-token'
import { issueAgentToken, verifyAgentToken } from '../server/utils/agent-token'
import { isAgentPath, orgSlugFromPath } from '../server/utils/access'
import { canSendAgentMessage, sendBody, threadHasRoom, THREAD_EXCHANGE_CAP, githubComment } from '../server/utils/agent-message-rules'
import { neutraliseMentions } from '../server/utils/mentions'
import { createRateLimiter } from '../server/utils/rate-limit'

const uuid = '11111111-1111-4111-8111-111111111111'
const ok = { kind: 'ask', to: { principalId: uuid }, taskId: uuid, text: 'hi' }

beforeAll(() => { process.env.RUN_TOKEN_SECRET = 'r'.repeat(40) })

describe('tokens', () => {
  test('an agent token verifies and carries org, principal and session', () => {
    const { token, exp, sessionId } = issueAgentToken('org-1', 'p-1')
    expect(verifyAgentToken(token)).toEqual({ typ: 'agent', orgId: 'org-1', principalId: 'p-1', sessionId, exp })
  })
  test('expired, tampered and malformed tokens are refused', () => {
    expect(verifyAgentToken(issueAgentToken('o', 'p', -5).token)).toBeNull()
    const parts = issueAgentToken('o', 'p').token.split('.')
    const forged = Buffer.from(JSON.stringify({ typ: 'agent', orgId: 'other', principalId: 'p', sessionId: 's', exp: 9e9 })).toString('base64url')
    expect(verifyAgentToken(`${parts[0]}.${forged}.${parts[2]}`)).toBeNull()
    expect(verifyAgentToken(parts.slice(0, 2).join('.'))).toBeNull()
    expect(verifyAgentToken('not-a-token')).toBeNull()
  })
  test('a token signed with another secret is refused', () => {
    expect(verifyAgentToken(signToken({ typ: 'agent', orgId: 'o', principalId: 'p', sessionId: 's' }, 'x'.repeat(40), 60).token)).toBeNull()
  })
  test('a run token is never an agent token, and run tokens still work after the refactor', () => {
    const run = issueRunToken('run-1', 'agent-1', 60)
    expect(verifyAgentToken(run)).toBeNull()
    expect(verifyRunToken(run)).toEqual({ runId: 'run-1', agentId: 'agent-1' })
    expect(verifyRunToken(issueRunToken('r', 'a', -1))).toBeNull()
  })
  test('verifyToken needs a numeric exp', () => {
    const noExp = signToken({}, 's', 60).token.split('.')
    const payload = Buffer.from(JSON.stringify({ a: 1 })).toString('base64url')
    expect(verifyToken(`${noExp[0]}.${payload}.${noExp[2]}`, 's')).toBeNull()
  })
})

describe('path guard', () => {
  test('bearer tokens are accepted only on /api/orgs/:slug/messages and below', () => {
    for (const p of ['/api/orgs/acme/messages', '/api/orgs/acme/messages/unread', '/api/orgs/acme/messages/ack?x=1', '/API/orgs/acme//messages']) expect(isAgentPath(p)).toBe(true)
    for (const p of ['/api/orgs/acme/messagesx', '/api/orgs/acme/agents', '/api/orgs/acme/tasks/messages', '/api/me/inbox', '/api/orgs/acme/agent-tokens']) expect(isAgentPath(p)).toBe(false)
  })
  test('it never disagrees with the org guard about which org a path names', () => {
    expect(orgSlugFromPath('/api/orgs/acme/messages/unread')).toBe('acme')
  })
})

describe('send body limits', () => {
  test('accepts a plain ask and defaults links to []', () => {
    const r = sendBody.safeParse(ok)
    expect(r.success && r.data.links).toEqual([])
  })
  test('rejects what FADR-09 rules out', () => {
    const bad = (x: object) => sendBody.safeParse({ ...ok, ...x }).success
    expect(bad({ text: '' })).toBe(false)
    expect(bad({ text: 'x'.repeat(4001) })).toBe(false)
    expect(bad({ text: 'x'.repeat(4000) })).toBe(true)
    expect(bad({ links: Array(6).fill('https://a.example/x') })).toBe(false)
    expect(bad({ links: ['http://a.example/x'] })).toBe(false)
    expect(bad({ links: ['javascript:alert(1)'] })).toBe(false)
    expect(bad({ kind: 'handoff' })).toBe(false) // handoffs keep their own route
    expect(bad({ to: { role: 'ceo' } })).toBe(false)
    expect(bad({ taskId: undefined })).toBe(false) // needs a task or a thread
    expect(bad({ taskId: undefined, threadId: uuid })).toBe(true)
  })
})

describe('mentions', () => {
  test('every @mention is wrapped, emails are left alone', () => {
    expect(neutraliseMentions('ping @alice and @org/team-1, mail bob@example.com')).toBe('ping `@alice` and `@org/team-1`, mail bob@example.com')
    expect(neutraliseMentions('@a\n@b')).toBe('`@a`\n`@b`')
    expect(neutraliseMentions('already `@x`')).toBe('already `@x`')
  })
  test('the comment keeps role, kind and links, with links in angle brackets', () => {
    expect(githubComment('qa-agent', 'ask', 'q?', ['https://a.example/x'])).toBe('[qa-agent] [ask]\nq?\n\n<https://a.example/x>')
  })
})

describe('rate limiter', () => {
  test('the 31st hit inside a minute is refused, and the window slides', () => {
    let t = 0
    const rl = createRateLimiter(30, 60_000, () => t)
    for (let i = 0; i < 30; i++) expect(rl.allow('p')).toBe(true)
    expect(rl.allow('p')).toBe(false)
    expect(rl.allow('q')).toBe(true) // per principal
    t = 60_001
    expect(rl.allow('p')).toBe(true)
  })
})

describe('roles and the loop cap', () => {
  test('every agent role may send, people roles may not', () => {
    for (const r of ['spec-agent', 'build-agent', 'qa-agent', 'review-agent', 'launch-agent', 'marketing-agent', 'summary-agent']) expect(canSendAgentMessage(r)).toBe(true)
    for (const r of ['owner', 'viewer', 'engineer']) expect(canSendAgentMessage(r)).toBe(false)
  })
  test('a thread holds six agent-only exchanges; the seventh stops it', () => {
    expect(THREAD_EXCHANGE_CAP).toBe(6)
    expect(threadHasRoom(5)).toBe(true)
    expect(threadHasRoom(6)).toBe(false)
  })
})
