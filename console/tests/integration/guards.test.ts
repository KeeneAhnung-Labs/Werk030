// Guards that must fail loudly: the org access check, the GitHub webhook and the audit log (FNFR-31, 22, 38).
// The HTTP part needs a production build, like authz.test.ts; the audit part only needs the database.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { createHmac } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cookieFor, ENTRY, noDocker, SECRET, startConsole, startTestEnv, type TestEnv } from './helpers'
import { activity, approvalRequests, cards, memberships, notifications, orgs, principals, repoLinks } from '../../server/db/schema'

const PORT = 3991
const BASE = `http://localhost:${PORT}`

describe.skipIf(noDocker)('guards', () => {
  let env: TestEnv
  let orgId: string
  let ownerId: string

  beforeAll(async () => {
    env = await startTestEnv()
    const [org] = await env.db.insert(orgs).values({ slug: 'acme', name: 'Acme' }).returning()
    orgId = org!.id
    for (const role of ['marketing', 'owner'] as const) { // marketing first: the reviewer must not end up as requester
      const [p] = await env.db.insert(principals).values({ orgId, kind: 'human', name: role, zitadelId: role }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId, role })
      if (role === 'owner') ownerId = p!.id
    }
    await env.db.insert(repoLinks).values({ orgId, repo: 'acme/shop', githubInstallationId: 1 })
  }, 120_000)
  afterAll(async () => { await env?.stop() })

  /** Runs `fn` while `table` is missing, so every query on it fails. */
  async function without(table: string, fn: () => Promise<void>): Promise<void> {
    await env.db.execute(sql.raw(`ALTER TABLE ${table} RENAME TO ${table}_away`))
    try { await fn() } finally { await env.db.execute(sql.raw(`ALTER TABLE ${table}_away RENAME TO ${table}`)) }
  }

  test('the audit log takes new rows and refuses every change to old ones', async () => {
    const [row] = await env.db.insert(activity).values({ orgId, actorId: ownerId, action: 'test.first' }).returning()
    for (const statement of [`UPDATE activity SET action = 'edited'`, 'DELETE FROM activity', 'TRUNCATE activity']) {
      const err = await env.db.execute(sql.raw(statement)).then(() => null, (e: Error) => e)
      expect(`${statement}: ${String((err?.cause as Error | undefined)?.message ?? err?.message)}`).toContain('append-only')
    }
    expect((await env.db.select().from(activity)).map(a => [a.id, a.action])).toEqual([[row!.id, 'test.first']])
  })

  describe.skipIf(!existsSync(ENTRY))('over HTTP', () => {
    let server: { kill: () => void }
    beforeAll(async () => { server = await startConsole(env, PORT) }, 60_000)
    afterAll(() => server?.kill())

    const deliver = async (event: string, payload: object): Promise<number> => {
      const body = JSON.stringify({ repository: { full_name: 'acme/shop' }, ...payload })
      return (await fetch(`${BASE}/api/github/webhook`, {
        method: 'POST', body,
        headers: {
          'content-type': 'application/json', 'x-github-event': event,
          'x-hub-signature-256': 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex'),
        },
      })).status
    }
    const issue = (number: number, state: string, updated_at: string) =>
      ({ action: 'edited', issue: { number, title: 't', html_url: `https://example.test/${number}`, state, updated_at } })
    const mergedPr = {
      action: 'closed',
      pull_request: {
        number: 7, title: 'New page', html_url: 'https://example.test/pr/7', state: 'closed', merged_at: new Date(Date.now() + 60_000).toISOString(),
        updated_at: '2026-01-02T00:00:00Z', labels: [{ name: 'release:customer-facing' }],
      },
    }

    test('a failed membership lookup is an error, never a 200', async () => {
      const cookie = await cookieFor('owner')
      const get = () => fetch(`${BASE}/api/orgs/acme/agents`, { headers: { cookie }, redirect: 'manual' })
      await without('memberships', async () => { expect((await get()).status).toBe(503) })
      expect((await get()).status).toBe(200)
    })

    test('a delivery that cannot be saved fails, and works when sent again', async () => {
      await without('cards', async () => { expect(await deliver('issues', issue(1, 'open', '2026-01-01T00:00:00Z'))).toBe(500) })
      expect(await deliver('issues', issue(1, 'open', '2026-01-01T00:00:00Z'))).toBe(200)
      expect((await env.db.select().from(cards)).map(c => c.githubNumber)).toEqual([1])
    })

    test('an old delivery sent again does not undo newer news', async () => {
      expect(await deliver('issues', issue(2, 'closed', '2026-01-02T00:00:00Z'))).toBe(200)
      expect(await deliver('issues', issue(2, 'open', '2026-01-01T00:00:00Z'))).toBe(200)
      const status = async () => (await env.db.select().from(cards)).find(c => c.githubNumber === 2)!.status
      expect(await status()).toBe('closed')
      expect(await deliver('issues', issue(2, 'open', '2026-01-03T00:00:00Z'))).toBe(200)
      expect(await status()).toBe('open')
    })

    test('a merge delivered many times asks for one launch review, all or nothing', async () => {
      await without('notifications', async () => { expect(await deliver('pull_request', mergedPr)).toBe(500) })
      expect(await env.db.select().from(approvalRequests)).toHaveLength(0)
      const statuses = await Promise.all(Array.from({ length: 5 }, () => deliver('pull_request', mergedPr)))
      expect(statuses).toEqual([200, 200, 200, 200, 200])
      const reviews = await env.db.select().from(approvalRequests)
      expect(reviews).toHaveLength(1)
      expect(reviews[0]!.requestedBy).toBe(ownerId)
      expect(await env.db.select().from(notifications)).toHaveLength(1)
    })
  })
})
