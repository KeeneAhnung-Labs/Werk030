// The poll that catches what the webhook missed (FNFR-12), against real Postgres and a made-up GitHub.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { noDocker, startTestEnv, type TestEnv } from './helpers'
import { pollGitHub } from '../../workers/github-sync'
import type { GitHubIo } from '../../server/utils/github-token'
import { approvalRequests, cards, memberships, orgs, principals, repoLinks } from '../../server/db/schema'

const MINUTE = 60_000
const at = (ms: number) => new Date(Date.now() + ms).toISOString()

describe.skipIf(noDocker)('GitHub poll', () => {
  let env: TestEnv
  let items: Array<Record<string, unknown>> = []
  let asked: URL[] = []
  let broken = ''

  const io: GitHubIo = {
    mint: async () => 'token',
    fetch: async (address) => {
      const url = new URL(address)
      asked.push(url)
      if (broken && url.pathname.includes(broken)) return new Response('', { status: 500 })
      const { state, since, page } = Object.fromEntries(url.searchParams) as Record<string, string>
      const found = items.filter((i) => (state === 'all' || i.state === state) && (!since || (i.updated_at as string) >= since))
      return Response.json(found.slice((Number(page) - 1) * 100, Number(page) * 100))
    },
  }
  const issue = (number: number, state = 'open', updated_at = at(0), over = {}) =>
    ({ number, title: `t${number}`, html_url: `https://example.test/${number}`, state, updated_at, labels: [], ...over })
  const card = async (n: number) => (await env.db.select().from(cards).where(eq(cards.githubNumber, n)))[0]
  const link = async () => (await env.db.select().from(repoLinks).where(eq(repoLinks.repo, 'acme/shop')))[0]!
  /** As if the last read was ten minutes ago. */
  const poll = async () => {
    asked = []
    await env.db.update(repoLinks).set({ syncedAt: new Date(Date.now() - 10 * MINUTE) })
    await pollGitHub(env.db, io)
  }

  beforeAll(async () => {
    env = await startTestEnv()
    const [org] = await env.db.insert(orgs).values({ slug: 'acme', name: 'Acme' }).returning()
    for (const role of ['owner', 'marketing'] as const) {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'human', name: role }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role })
    }
    await env.db.insert(repoLinks).values({ orgId: org!.id, repo: 'acme/shop', githubInstallationId: 1 })
  }, 120_000)
  afterAll(async () => { await env?.stop() })

  test('the first read brings in everything open, however old, over more than one page', async () => {
    items = Array.from({ length: 130 }, (_, i) => issue(i + 1, 'open', '2026-01-01T00:00:00.000Z'))
    items.push(issue(200, 'closed', '2026-01-01T00:00:00.000Z'))
    await pollGitHub(env.db, io)
    expect(await env.db.select().from(cards)).toHaveLength(130)
    expect((await link()).syncedAt).not.toBeNull()
  })

  test('a repository read a moment ago is left alone', async () => {
    asked = []
    await pollGitHub(env.db, io)
    expect(asked).toEqual([])
  })

  test('a missed close arrives, a PR is a PR, and only what changed is asked for', async () => {
    items = [issue(1, 'closed'), issue(300, 'open', at(0), { pull_request: { merged_at: null } })]
    await poll()
    expect(asked.map((u) => u.searchParams.get('state') ?? u.pathname)).toEqual(['all', '/repos/acme/shop/pulls/300'])
    expect((await card(1))!.status).toBe('closed')
    expect((await card(300))!.kind).toBe('pr')
  })

  test('a missed customer-facing merge asks for one launch review; a merge from before the link asks for none', async () => {
    const merged = (n: number, merged_at: string) =>
      issue(n, 'closed', at(0), { labels: [{ name: 'release:customer-facing' }], pull_request: { merged_at } })
    items = [merged(301, at(MINUTE)), merged(302, '2025-01-01T00:00:00Z')]
    await poll()
    await poll()
    expect((await env.db.select().from(approvalRequests)).map((a) => a.payload)).toEqual([{ pr_url: 'https://example.test/301', issue_title: 't301' }])
  })

  test('a failed read is tried again from the same point, and other repositories still get theirs', async () => {
    const [org] = await env.db.insert(orgs).values({ slug: 'bravo', name: 'Bravo' }).returning()
    await env.db.insert(repoLinks).values({ orgId: org!.id, repo: 'bravo/web', githubInstallationId: 2 })
    items = [issue(400)]
    broken = 'acme/shop'
    await poll()
    const failedAt = (await link()).syncedAt!
    expect(Date.now() - failedAt.getTime()).toBeGreaterThan(9 * MINUTE)
    expect((await env.db.select().from(cards).where(eq(cards.githubNumber, 400))).map((c) => c.orgId)).toEqual([org!.id])
    broken = ''
    await pollGitHub(env.db, io)
    expect(await env.db.select().from(cards).where(eq(cards.githubNumber, 400))).toHaveLength(2)
  })
})
