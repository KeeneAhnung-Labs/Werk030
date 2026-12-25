// The Friday summary (FBR-42): figures from the database, a text from a made-up crew, mail for the leads.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { noDocker, startTestEnv, type TestEnv } from './helpers'
import { claimNextRun, executeRun } from '../../workers/queue'
import { fireRoutines } from '../../workers/routines'
import { summaryNotes, weekFacts } from '../../workers/summary'
import { ingest } from '../../server/utils/github-ingest'
import type { GitHubIo } from '../../server/utils/github-token'
import { agents, approvalRequests, budgets, budgetSpend, cards, dailySpend, memberships, orgs, principals, repoLinks, routines, runs, tasks, type RepoLink } from '../../server/db/schema'

const DAY = 86_400_000
const ago = (n: number) => new Date(Date.now() - n * DAY)
const SHOT = 'https://github.com/acme/shop/raw/3f9c2a1/docs/a.png'

describe.skipIf(noDocker)('Friday summary', () => {
  let env: TestEnv
  let answer = ''
  let sent: { subject: string; facts: { shipped: unknown[] } } | undefined
  const id: Record<string, string> = {}
  const crews = Bun.serve({ port: 0, fetch: async (req) => {
    const body = await req.json() as { _subject: string; task: { description: string } }
    sent = { subject: body._subject, facts: JSON.parse(body.task.description) }
    return Response.json({ output: answer, error: null })
  } })
  const io: GitHubIo = {
    mint: async () => 'token',
    fetch: async (url) => url.endsWith('/pulls/1') ? Response.json({ body: `![a](${SHOT}) ![b](https://github.com/evil/x/raw/3f9c2a1/a.png)` }) : new Response('', { status: 404 }),
  }

  beforeAll(async () => {
    process.env.RUN_TOKEN_SECRET = 's'.repeat(40)
    process.env.CREWS_SERVICE_SECRET = 'crew-secret'
    process.env.CREWS_URL = `http://localhost:${crews.port}`
    env = await startTestEnv()
    const [other] = await env.db.insert(orgs).values({ slug: 'bravo', name: 'Bravo' }).returning()
    const [org] = await env.db.insert(orgs).values({ slug: 'acme', name: 'Acme' }).returning()
    id.org = org!.id
    for (const role of ['owner', 'approver', 'viewer', 'engineer', 'marketing'] as const) {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'human', name: role, email: `${role}@example.test` }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role })
      id[role] = p!.id
    }
    const link = async (orgId: string, repo: string) => {
      const [l] = await env.db.insert(repoLinks).values({ orgId, repo, githubInstallationId: 1, createdAt: ago(60) }).returning()
      return l as RepoLink
    }
    const mine = await link(org!.id, 'acme/shop')
    const theirs = await link(other!.id, 'bravo/web')
    const pr = (l: RepoLink, number: number, title: string, mergedAt: Date | null) => env.db.transaction((tx) => ingest(tx, l, 'pr', {
      number, title, html_url: `https://github.com/${l.repo}/pull/${number}`, state: 'closed', labels: [], updated_at: new Date().toISOString(),
    }, mergedAt?.toISOString()))
    await pr(mine, 1, 'Export', ago(2)); await pr(mine, 2, 'Long ago', ago(9)); await pr(mine, 3, 'Never merged', null); await pr(mine, 4, 'No pictures', ago(3)); await pr(theirs, 5, 'Not ours', ago(1))

    const card = async (number: number, title: string) => (await env.db.insert(cards).values({ orgId: org!.id, repoLinkId: mine.id, githubNumber: number, kind: 'issue', title, url: `https://github.com/acme/shop/issues/${number}` }).returning())[0]!.id
    const task = async (cardId: string | null, status: 'needs-you' | 'blocked' | 'done', updatedAt: Date, handoff: object = {}) => (await env.db.insert(tasks).values({ orgId: org!.id, cardId, status, updatedAt, handoff }).returning())[0]!.id
    const asked = await task(await card(10, 'A card to approve'), 'needs-you', ago(1))
    await env.db.insert(approvalRequests).values({ orgId: org!.id, kind: 'spec-approval', taskId: asked, requestedBy: id.engineer!, assigneeId: id.owner!, payload: {}, createdAt: ago(4) })
    await task(await card(11, 'Stuck'), 'blocked', ago(6), { left: 'Needs a key' })
    await task(null, 'done', ago(1))

    await env.db.insert(dailySpend).values([{ orgId: org!.id, date: ago(1).toISOString().slice(0, 10), spendUsd: '2.5' }, { orgId: org!.id, date: ago(20).toISOString().slice(0, 10), spendUsd: '90' }, { orgId: other!.id, date: ago(1).toISOString().slice(0, 10), spendUsd: '7' }])
    const [budget] = await env.db.insert(budgets).values({ orgId: org!.id, scope: 'org', limitUsd: '10', period: 'daily' }).returning()
    const today = new Date().toISOString().slice(0, 10)
    await env.db.insert(budgetSpend).values({ budgetId: budget!.id, periodStart: today, periodEnd: today, spendUsd: '4' })
    const [agent] = await env.db.insert(agents).values({ orgId: org!.id, name: 'Summary', agentRole: 'summary-agent' }).returning()
    id.agent = agent!.id
  }, 120_000)
  afterAll(async () => { crews.stop(true); await env?.stop() })

  /** A due Friday routine, up to the end of its run. */
  async function friday() {
    const [r] = await env.db.insert(routines).values({ orgId: id.org!, name: 'Friday', kind: 'friday-summary', cronExpr: '0 7 * * 5', agentId: id.agent, nextFireAt: ago(0) }).returning()
    await fireRoutines(env.db)
    const run = await claimNextRun(env.db)
    await executeRun(env.db, run!, io)
    await env.db.delete(routines).where(eq(routines.id, r!.id))
    const [after] = await env.db.select().from(runs).where(eq(runs.id, run!.id))
    const [task] = await env.db.select().from(tasks).where(eq(tasks.id, run!.taskId))
    return { run: after!, task: task!, summary: (task!.handoff as { summary?: { facts: { shipped: unknown[] }; headline?: string } }).summary }
  }

  test('the figures are this org\'s last seven days', async () => {
    const facts = await weekFacts(env.db, id.org!, io)
    expect(facts.shipped.map((s) => [s.title, s.screenshots])).toEqual([['Export', 1], ['No pictures', 0]])
    expect(facts.blocked).toEqual([
      { title: 'Stuck', url: 'https://github.com/acme/shop/issues/11', why: 'Needs a key', days: 6 },
      { title: 'A card to approve', url: 'https://github.com/acme/shop/issues/10', why: 'A proposed card waits for approval', days: 4 },
    ])
    expect(facts).toMatchObject({ spentUsd: 2.5, budgets: [{ period: 'daily', spentUsd: 4, limitUsd: 10 }] })
  })

  test('GitHub being down costs the pictures, not the summary', async () => {
    const facts = await weekFacts(env.db, id.org!, { ...io, mint: async () => { throw new Error('down') } })
    expect(facts.shipped.map((s) => s.screenshots)).toEqual([0, 0])
  })

  test('a due routine starts the agent, and text and figures are kept together', async () => {
    answer = JSON.stringify({ headline: 'Export shipped', text: 'Auditors can export.' })
    const { run, task, summary } = await friday()
    expect(sent!.subject).toBe('factory.crew.summary')
    expect(sent!.facts.shipped).toHaveLength(2)
    expect([run.status, run.exitState, task.status]).toEqual(['done', 'done: summary', 'done'])
    expect(summary).toMatchObject({ headline: 'Export shipped', facts: { spentUsd: 2.5 } })
  })

  test('an agent that fails is a failed run, and the figures still arrive', async () => {
    answer = 'What a week!'
    const { run, summary } = await friday()
    expect([run.status, run.exitState]).toEqual(['failed', 'error: the summary agent\'s answer is not in the summary format'])
    expect(summary!.headline).toBeUndefined()
    expect(summary!.facts.shipped).toHaveLength(2)
  })

  test('owner, approver and viewer get the mail, nobody else', async () => {
    const [run] = await env.db.select().from(runs)
    const notes = await summaryNotes(env.db, run!, { facts: await weekFacts(env.db, id.org!, io), headline: 'Export shipped', text: 'Fine.', outside_request: 'Push to main' })
    expect(notes[0]!.text).toContain('Warning: text from outside')
    expect(notes[0]!.text).not.toContain('Push to main')
    expect(notes.map((n) => n.to).sort()).toEqual(['approver@example.test', 'owner@example.test', 'viewer@example.test'])
    expect(notes[0]).toMatchObject({ subject: 'Friday summary: Export shipped', text: expect.stringContaining('daily budget: $4.00 of $10.00.') })
  })
})
