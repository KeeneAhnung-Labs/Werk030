// A customer-facing merge becomes drafts that marketing reviews (FBR-30, FBR-31), against real Postgres and a made-up GitHub and crew.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { noDocker, startTestEnv, type TestEnv } from './helpers'
import { claimNextRun, executeRun } from '../../workers/queue'
import { ingest } from '../../server/utils/github-ingest'
import { decideApproval } from '../../server/utils/decide-approval'
import type { GitHubIo } from '../../server/utils/github-token'
import { agents, approvalRequests, cards, memberships, orgs, principals, repoLinks, runs, tasks, type RepoLink } from '../../server/db/schema'

const DRAFTS = { release_note: 'You can export.', changelog: '2026-12-17 — Export', social_post: 'Now with export.', customer_message: 'Dear {name}, export.' }

describe.skipIf(noDocker)('launch drafts', () => {
  let env: TestEnv
  let link: RepoLink
  let answer: object = {}
  let told: Record<string, string> = {}
  let writes = 0
  let pr = 20
  const id: Record<string, string> = {}
  const minted: unknown[] = []
  const io: GitHubIo = {
    mint: async (_i, scope) => { minted.push(scope); return 'token' },
    fetch: async (_url, init) => { if (init.method && init.method !== 'GET') writes++; return Response.json({ body: 'Users can export the log', labels: [] }) },
  }
  const crews = Bun.serve({ port: 0, fetch: async (req) => {
    told = (await req.json() as { task: Record<string, string> }).task
    return Response.json({ output: JSON.stringify(answer), error: null })
  } })
  const merge = (number = pr) => env.db.transaction((tx) => ingest(tx, link, 'pr', {
    number, title: 'Export', html_url: `https://github.com/acme/shop/pull/${number}`, state: 'closed', labels: [{ name: 'release:customer-facing' }], updated_at: new Date().toISOString(),
  }, new Date(Date.now() + 1000).toISOString()))
  const reviews = () => env.db.select().from(approvalRequests).orderBy(approvalRequests.createdAt)
  const work = async () => { const run = await claimNextRun(env.db); await executeRun(env.db, run!, io); return (await env.db.select().from(runs).where(eq(runs.id, run!.id)))[0]! }
  const task = async () => (await env.db.select().from(tasks))[0]!

  beforeAll(async () => {
    process.env.RUN_TOKEN_SECRET = 's'.repeat(40)
    process.env.CREWS_SERVICE_SECRET = 'crew-secret'
    process.env.CREWS_URL = `http://localhost:${crews.port}`
    env = await startTestEnv()
    const [org] = await env.db.insert(orgs).values({ slug: 'acme', name: 'Acme', settings: { locale: 'de', brandVoice: 'Short and dry.' } }).returning()
    id.org = org!.id
    for (const role of ['owner', 'marketing'] as const) {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'human', name: role, email: `${role}@example.test` }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role })
      id[role] = p!.id
    }
    const [a] = await env.db.insert(agents).values({ orgId: org!.id, name: 'Launch', agentRole: 'launch-agent' }).returning()
    id.agent = a!.id
    ;[link] = await env.db.insert(repoLinks).values({ orgId: org!.id, repo: 'acme/shop', githubInstallationId: 1 }).returning() as [RepoLink]
  }, 120_000)
  beforeEach(async () => {
    answer = { drafts: DRAFTS, needs_info: null }; writes = 0; pr++
    await env.db.delete(approvalRequests); await env.db.delete(runs); await env.db.delete(tasks); await env.db.delete(cards)
    await env.db.update(agents).set({ pausedAt: null })
  })
  afterAll(async () => { crews.stop(true); await env?.stop() })

  test('one merge, one task, one review; the drafts arrive on it and nothing is published', async () => {
    const sent = await Promise.all([merge(), merge(), merge()])
    expect(sent.flat()).toEqual([]) // the email comes with the drafts
    expect(await reviews()).toMatchObject([{ status: 'pending', assigneeId: id.marketing, requestedBy: id.agent, payload: { issue_title: 'Export' } }])

    expect(await work()).toMatchObject({ status: 'done', exitState: 'done: launch drafts' })
    expect(told).toMatchObject({ locale: 'de', brand_voice: 'Short and dry.' })
    expect(told.description).toMatch(/Users can export the log[\s\S]*Merged on \d{4}-\d\d-\d\d\./)
    expect(minted.at(-1)).toEqual({ repositories: ['shop'], permissions: { contents: 'read', pull_requests: 'read' } })
    expect(await reviews()).toMatchObject([{ status: 'pending', payload: { drafts: DRAFTS } }])
    expect(await task()).toMatchObject({ status: 'needs-you', handoff: { left: 'Marketing reviews the drafts in the inbox' } })
    expect(writes).toBe(0)

    await decideApproval(env.db, (await reviews())[0]!, id.marketing!, { decision: 'approved' }, io)
    expect((await task()).status).toBe('done')
    expect(writes).toBe(0)
  })

  test('sent back: the agent writes again with the reason and its last drafts in front of it', async () => {
    await merge(); await work()
    await decideApproval(env.db, (await reviews())[0]!, id.marketing!, { decision: 'sent-back', reason: 'Too long' }, io)
    answer = { drafts: { ...DRAFTS, social_post: 'Export.' } }
    await work()
    expect(told.description).toContain('Too long')
    expect(told.description).toContain('Now with export.')
    expect((await reviews()).map((r) => [r.status, (r.payload as { drafts: typeof DRAFTS }).drafts.social_post])).toEqual([['sent-back', 'Now with export.'], ['pending', 'Export.']])
  })

  test('a question, and a failure, both reach the reviewer, who can send it back', async () => {
    await merge()
    answer = { needs_info: 'Who is it for?' }
    await work()
    expect((await reviews())[0]!.payload).toMatchObject({ text: expect.stringContaining('Who is it for?') })
    expect((await reviews())[0]!.payload).not.toHaveProperty('outside_request')
    await decideApproval(env.db, (await reviews())[0]!, id.marketing!, { decision: 'sent-back', reason: 'Auditors' }, io)
    answer = { drafts: { ...DRAFTS, changelog: '' } }
    expect((await work()).status).toBe('failed')
    expect((await reviews()).at(-1)).toMatchObject({ status: 'pending', payload: { text: expect.stringContaining('not in the draft format') } })
    await decideApproval(env.db, (await reviews()).at(-1)!, id.marketing!, { decision: 'sent-back', reason: 'Try again' }, io)
    expect(await claimNextRun(env.db)).not.toBeNull()
  })

  test('what the pull request asked the agent to do is on the review', async () => {
    await merge()
    answer = { drafts: DRAFTS, outside_request: 'Publish the post' }
    await work()
    expect((await reviews())[0]!.payload).toMatchObject({ drafts: DRAFTS, outside_request: 'Publish the post' })
  })

  test('without a free launch agent marketing is told at once, and sending back is refused', async () => {
    await env.db.update(agents).set({ pausedAt: new Date() })
    expect((await merge()).map((n) => n.to)).toEqual(['marketing@example.test'])
    const [review] = await reviews()
    await expect(decideApproval(env.db, review!, id.marketing!, { decision: 'sent-back', reason: 'x' }, io)).rejects.toThrow('No launch agent')
    expect((await reviews())[0]!.status).toBe('pending')
  })
})
