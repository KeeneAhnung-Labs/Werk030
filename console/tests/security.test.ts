// Session sealing and the org access rules. Run: bun test tests/security.test.ts
import { describe, expect, test } from 'bun:test'
import { createApp, createRouter, defineEventHandler, toWebHandler } from 'h3'
import { canAccess, canDecide, orgSlugFromPath } from '../server/utils/access'
import { readSession, writeSession } from '../server/utils/session'

const SECRET = 'x'.repeat(32)
const DATA = { zitadelId: 'z-1', email: 'a@test.local', name: 'A', expiresAt: Math.floor(Date.now() / 1000) + 60 }

async function seal(data: typeof DATA, secret = SECRET): Promise<string> {
  const app = createApp().use(createRouter().get('/', defineEventHandler(async (e) => {
    await writeSession(e, secret, data)
    return 'ok'
  })))
  const res = await toWebHandler(app)(new Request('http://localhost/'))
  const cookie = res.headers.getSetCookie().at(-1)!
  return decodeURIComponent(/session=([^;]+)/.exec(cookie)![1]!)
}

describe('session cookie', () => {
  test('round-trips and hides its content', async () => {
    const sealed = await seal(DATA)
    expect(sealed).not.toContain('z-1')
    expect(await readSession(sealed, SECRET)).toEqual(DATA)
  })
  test('rejects forged, tampered, foreign and expired cookies', async () => {
    const forged = Buffer.from(JSON.stringify(DATA)).toString('base64')
    const sealed = await seal(DATA)
    expect(await readSession(forged, SECRET)).toBeNull()
    expect(await readSession(sealed.slice(0, 60) + (sealed[60] === 'a' ? 'b' : 'a') + sealed.slice(61), SECRET)).toBeNull()
    expect(await readSession(sealed, 'y'.repeat(32))).toBeNull()
    expect(await readSession(await seal({ ...DATA, expiresAt: 1 }), SECRET)).toBeNull()
  })
  test('fails closed without a strong secret', async () => {
    await expect(readSession('anything', '')).rejects.toThrow('SESSION_SECRET')
  })
})

describe('org access', () => {
  test('guards every spelling of an org path', () => {
    for (const p of ['/api/orgs/acme', '/api/orgs/acme/agents?x=1', '//api//orgs/acme/runs', '/API/Orgs/acme/runs'])
      expect(orgSlugFromPath(p)).toBe('acme')
    for (const p of ['/api/orgs', '/api/orgs/', '/api/me/inbox', '/orgs/acme'])
      expect(orgSlugFromPath(p)).toBeNull()
  })
  test('viewers and unknown roles cannot write', () => {
    expect(canAccess('viewer', 'GET', '/api/orgs/acme/agents')).toBe(true)
    for (const role of ['viewer', 'build-agent', 'nonsense'])
      for (const path of ['agents', 'lessons', 'messages']) expect(canAccess(role, 'POST', `/api/orgs/acme/${path}`)).toBe(false)
  })
  test('a route nobody listed refuses everyone, however its path is spelled', () => {
    for (const path of ['new-thing', 'agents/1/promote', 'lessons/../agents', 'AGENTS', '%61gents', ''])
      expect(`${path} ${canAccess('owner', 'POST', `/api/orgs/acme/${path}`)}`).toBe(`${path} false`)
    expect(canAccess('owner', 'DELETE', '/api/orgs/acme/budgets/1')).toBe(false)
    for (const path of ['/api/orgs/acme/agents/', '//api//orgs/acme//agents?x=1', '/API/Orgs/acme/agents']) {
      expect(canAccess('owner', 'POST', path)).toBe(true)
      expect(canAccess('marketing', 'POST', path)).toBe(false)
    }
  })
  test('each kind of approval has its own deciders, and no agent is one', () => {
    const roles = ['owner', 'engineer', 'approver', 'marketing', 'viewer', 'review-agent']
    const who = (kind: string) => roles.filter(role => canDecide(role, kind))
    expect(who('spec-approval')).toEqual(['owner', 'approver'])
    expect(who('business-acceptance')).toEqual(['owner', 'approver'])
    expect(who('launch-review')).toEqual(['owner', 'marketing'])
    expect(who('merge-human-gate')).toEqual(['owner'])
    expect(who('agent-ask')).toEqual(['owner', 'engineer', 'approver', 'marketing'])
    expect(who('something-new')).toEqual([])
  })
})
