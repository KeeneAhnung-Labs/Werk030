// FNFR-10: lists and the inbox answer in under 300 ms (p95) with 10,000 tasks in the org. The production build, real Postgres.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cookieFor, ENTRY, noDocker, startConsole, startTestEnv, type TestEnv } from './helpers'
import { seedMany, seedPeople } from './seed-people'
import { serverState } from './server-state'
import { existsSync } from 'node:fs'

const PORT = 3993
const LIMIT_MS = 300
const STUCK_MS = 20_000
const LISTS = ['/api/orgs/acme/tasks', '/api/orgs/acme/tasks?status=needs-you', '/api/orgs/acme/approvals', '/api/orgs/acme/cards', '/api/orgs/acme/runs', '/api/orgs/acme/summary', '/api/me/inbox', '/me/inbox', '/orgs/acme']

describe.skipIf(noDocker || !existsSync(ENTRY))('speed at 10,000 tasks', () => {
  let env: TestEnv
  let server: { kill: () => void }
  let cookie = ''
  beforeAll(async () => {
    env = await startTestEnv()
    await seedMany(env, await seedPeople(env))
    server = await startConsole(env, PORT)
    cookie = await cookieFor('lead')
  }, 120_000)
  afterAll(async () => { server?.kill(); await env?.stop() })

  // Twice in CI (Linux ARM) the first request here was never answered: the server had sent its answer and no socket to
  // the port was left, yet fetch still waited. So no pooled connections here. If it still happens, print where it stands.
  async function get(path: string): Promise<{ status: number; body: string }> {
    let stage = 'no response headers'
    const abort = new AbortController()
    // looked at before the abort, while the request's socket is still open
    const stuck = setTimeout(async () => {
      console.error(`[stuck] ${path}: ${stage} after ${STUCK_MS} ms\n${await serverState(env, PORT)}`)
      abort.abort()
    }, STUCK_MS)
    try {
      const res = await fetch(`http://localhost:${PORT}${path}`, { headers: { cookie }, redirect: 'manual', keepalive: false, signal: abort.signal })
      stage = `status ${res.status}, body incomplete`
      return { status: res.status, body: await res.text() }
    } finally {
      clearTimeout(stuck)
    }
  }

  test.each(LISTS)('%s', async (path) => {
    const times: number[] = []
    for (let i = 0; i < 25; i++) {
      const started = performance.now()
      const { status, body } = await get(path)
      times.push(performance.now() - started)
      expect(status).toBe(200)
      expect(body).not.toContain('_degraded":true')
    }
    // The first five warm the server up
    const p95 = times.slice(5).sort((a, b) => a - b)[18]!
    console.log(`[speed] ${path} p95 ${Math.round(p95)} ms`)
    expect(p95).toBeLessThan(LIMIT_MS)
  }, 60_000)
})
