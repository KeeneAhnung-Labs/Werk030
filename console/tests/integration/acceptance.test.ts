// A business card's delivery goes to its approver (FBR-22), against real Postgres and a made-up GitHub.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { and, eq } from 'drizzle-orm'
import { noDocker, startTestEnv, type TestEnv } from './helpers'
import { ingest } from '../../server/utils/github-ingest'
import { decideApproval } from '../../server/utils/decide-approval'
import { pollGitHub } from '../../workers/github-sync'
import type { GitHubIo } from '../../server/utils/github-token'
import { agents, approvalRequests, cards, memberships, orgs, principals, repoLinks, tasks, type RepoLink } from '../../server/db/schema'

const AC = (done = true) => `Closes #7\n<!-- factory:ac -->\n- [${done ? 'x' : ' '}] a CSV downloads\\\n  ↳ e2e passes\n<!-- /factory:ac -->`

describe.skipIf(noDocker)('business acceptance', () => {
  let env: TestEnv
  let link: RepoLink
  const id: Record<string, string> = {}
  let sent: Array<{ path: string; body: any }> = []
  let refuse = false
  let listed: unknown[] = []
  const io: GitHubIo = {
    mint: async () => 'token',
    fetch: async (url, init) => {
      const { pathname } = new URL(url)
      if (init.method) sent.push({ path: pathname, body: JSON.parse(String(init.body)) })
      if (refuse) return new Response('', { status: 500 })
      if (pathname.endsWith('/issues') && !init.method) return Response.json(listed)
      return Response.json({ head: { sha: 'polled1', repo: { full_name: 'acme/shop' } } })
    },
  }
  const pr = (over: object = {}) => ({
    number: 20, title: 'Export', html_url: 'https://github.com/acme/shop/pull/20', state: 'open', draft: true, body: AC(), labels: [],
    updated_at: new Date().toISOString(), head: { sha: 'aaaaaaa1', repo: { full_name: 'acme/shop' } }, ...over,
  })
  const issue = (over: object = {}) => ({
    number: 7, title: 'Export the log', html_url: 'https://github.com/acme/shop/issues/7', state: 'open', labels: [{ name: 'needs:acceptance' }], updated_at: new Date().toISOString(), ...over,
  })
  const news = (kind: 'issue' | 'pr', item: object) => env.db.transaction((tx) => ingest(tx, link, kind, item as never))
  const asked = () => env.db.select().from(approvalRequests).where(eq(approvalRequests.kind, 'business-acceptance')).orderBy(approvalRequests.createdAt)
  const task = async () => (await env.db.select().from(tasks).where(eq(tasks.id, id.task!)))[0]!
  const reread = async (n = -1) => (await asked()).at(n)!

  beforeAll(async () => {
    env = await startTestEnv()
    const [org] = await env.db.insert(orgs).values({ slug: 'acme', name: 'Acme' }).returning()
    id.org = org!.id
    for (const role of ['owner', 'approver'] as const) {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'human', name: role, email: `${role}@example.test` }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role })
      id[role] = p!.id
    }
    const [bot] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'agent', name: 'Builder', agentRole: 'build-agent' }).returning()
    await env.db.insert(agents).values({ id: bot!.id, orgId: org!.id, name: 'Builder', agentRole: 'build-agent' })
    id.bot = bot!.id
    ;[link] = await env.db.insert(repoLinks).values({ orgId: org!.id, repo: 'acme/shop', githubInstallationId: 1 }).returning() as [RepoLink]
  }, 120_000)
  beforeEach(async () => {
    sent = []; refuse = false
    await env.db.delete(approvalRequests); await env.db.delete(tasks); await env.db.delete(cards)
    await news('issue', issue())
    const [card] = await env.db.select().from(cards)
    const [t] = await env.db.insert(tasks).values({ orgId: id.org!, cardId: card!.id, assigneeId: id.bot, status: 'done' }).returning()
    id.task = t!.id
  })
  afterAll(async () => { await env?.stop() })

  test('once every criterion is proved, the approver is asked, once, with the proof', async () => {
    expect(await news('pr', pr({ body: AC(false) }))).toEqual([])
    expect(await asked()).toEqual([])
    expect((await news('pr', pr())).map((n) => n.to)).toEqual(['approver@example.test'])
    expect(await news('pr', pr())).toEqual([])
    expect(await asked()).toMatchObject([{
      status: 'pending', assigneeId: id.approver, requestedBy: id.bot, taskId: id.task,
      payload: { pr_number: 20, issue_title: 'Export the log', criteria: [{ text: 'a CSV downloads', done: true, proof: 'e2e passes' }] },
    }])
  })

  test('a waiting request follows the pull request', async () => {
    await news('pr', pr())
    await news('pr', pr({ head: { sha: 'bbbbbbb2', repo: { full_name: 'acme/shop' } } }))
    expect(await asked()).toMatchObject([{ status: 'pending', payload: { head_sha: 'bbbbbbb2' } }])
  })

  test('no request for other cards, for a fork, or for a closed pull request', async () => {
    await news('pr', pr({ head: { sha: 'x', repo: { full_name: 'stranger/shop' } } }))
    await news('pr', pr({ head: { sha: 'x', repo: null } }))
    await news('pr', pr({ state: 'closed' }))
    await news('issue', issue({ labels: [], updated_at: new Date(Date.now() + 1000).toISOString() }))
    await news('pr', pr())
    expect(await asked()).toEqual([])
  })

  test('accepted: the task is done, the pull request says so, and nobody is asked again', async () => {
    await news('pr', pr({ draft: false, body: 'Closes #7' }))
    await decideApproval(env.db, await reread(), id.approver!, { decision: 'accepted' }, io)
    expect(sent).toEqual([{ path: '/repos/acme/shop/issues/20/comments', body: { body: '[approver] [accepted] at aaaaaaa' } }])
    expect((await task()).status).toBe('done')
    await news('pr', pr({ head: { sha: 'ccccccc3', repo: { full_name: 'acme/shop' } } }))
    expect(await asked()).toHaveLength(1)
  })

  test('sent back: the reason reaches the pull request and the agent, and new commits ask again', async () => {
    await news('pr', pr())
    await decideApproval(env.db, await reread(), id.approver!, { decision: 'sent-back', reason: 'No header row' }, io)
    expect(sent[0]!.body.body).toBe('[approver] [sent back] at aaaaaaa\nNo header row')
    expect(await task()).toMatchObject({ status: 'pending', handoff: { answers: [{ answer: 'No, sent back: No header row' }] } })
    await news('pr', pr())
    expect(await asked()).toHaveLength(1)
    await news('pr', pr({ head: { sha: 'ddddddd4', repo: { full_name: 'acme/shop' } } }))
    expect((await asked()).map((a) => a.status)).toEqual(['sent-back', 'pending'])
  })

  test('if GitHub refuses, nothing is decided; a delivery cannot be approved or rejected', async () => {
    await news('pr', pr())
    const req = await reread()
    refuse = true
    await expect(decideApproval(env.db, req, id.approver!, { decision: 'accepted' }, io)).rejects.toThrow('nothing was decided')
    expect([(await reread()).status, (await task()).status]).toEqual(['pending', 'done'])
    await expect(decideApproval(env.db, req, id.approver!, { decision: 'approved' }, io)).rejects.toThrow('Accept the delivery')
  })

  test('the poll asks too when the webhook was lost', async () => {
    const { head: _, ...fromList } = pr()
    listed = [{ ...fromList, pull_request: { merged_at: null } }]
    await pollGitHub(env.db, io)
    expect(await env.db.select().from(approvalRequests).where(and(eq(approvalRequests.kind, 'business-acceptance')))).toMatchObject([{ payload: { head_sha: 'polled1' } }])
  })
})
