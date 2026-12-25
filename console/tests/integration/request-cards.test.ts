// A request becomes cards a person decides on (FBR-12, FBR-13, FBR-15), against real Postgres and a made-up GitHub and crew.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { and, eq } from 'drizzle-orm'
import { noDocker, startTestEnv, type TestEnv } from './helpers'
import { claimNextRun, executeRun } from '../../workers/queue'
import { fileRequest } from '../../server/utils/requests'
import { ingest } from '../../server/utils/github-ingest'
import { decideApproval } from '../../server/utils/decide-approval'
import { approverByEmail } from '../../server/utils/approver'
import { answerAsk } from '../../server/utils/answer-ask'
import { startCard } from '../../server/utils/start-card'
import type { GitHubIo } from '../../server/utils/github-token'
import { activity, agents, approvalRequests, cards, memberships, notifications, orgs, principals, repoLinks, runs, tasks, type RepoLink } from '../../server/db/schema'

const CARD = {
  title: 'Export the audit log', problem: 'No export, says @alice', context: 'A table', fix: 'A CSV route',
  acceptance_criteria: ['a CSV downloads', 'it has a header'], risk: 'None identified', cites: ['FBR-52'],
}
const propose = (over: object = {}) => JSON.stringify({ cards: [CARD, { ...CARD, title: 'Keep it 90 days' }], needs_info: null, pending_decision: null, ...over })

describe.skipIf(noDocker)('request to cards', () => {
  let env: TestEnv
  let link: RepoLink
  let answer = ''
  let refuse = ''
  let calls: Array<{ method: string; path: string; body: any }> = []
  let issueNumber = 100
  const id: Record<string, string> = {}
  const minted: unknown[] = []

  const io: GitHubIo = {
    mint: async (_installation, scope) => { minted.push(scope); return 'token' },
    fetch: async (url, init) => {
      const path = new URL(url).pathname.replace('/repos/acme/shop/issues', '')
      const method = init.method ?? 'GET'
      const body = init.body ? JSON.parse(String(init.body)) : undefined
      if (method !== 'GET') calls.push({ method, path, body })
      if (refuse && path.includes(refuse)) return new Response('', { status: 500 })
      const number = Number(path.split('/')[1]) || ++issueNumber
      return Response.json({
        id: number * 1000, number, title: body?.title ?? 'from GitHub', state: body?.state ?? 'open', html_url: `https://github.com/acme/shop/issues/${number}`,
        updated_at: new Date().toISOString(), body: 'We need an export', labels: [{ name: 'dept:business' }],
      })
    },
  }
  let told = '' // what the crew was given
  const crews = Bun.serve({ port: 0, fetch: async (req) => {
    told = (await req.json() as { task: { description: string } }).task.description
    return Response.json({ output: answer, error: null })
  } })

  /** A request from the console, up to the end of the spec agent's run. */
  async function request(approverId?: string) {
    const filed = await fileRequest(env.db, link, id.marketing!, { kind: 'business', title: 'An export', body: 'b', detail: {}, approverId }, io)
    const run = await claimNextRun(env.db)
    calls = []
    await executeRun(env.db, run!, io)
    const [after] = await env.db.select().from(runs).where(eq(runs.id, run!.id))
    const [task] = await env.db.select().from(tasks).where(eq(tasks.id, filed.taskId!))
    return { filed, run: after!, task: task!, waiting: await env.db.select().from(approvalRequests).where(eq(approvalRequests.runId, run!.id)) }
  }
  const approval = async (a: string) => (await env.db.select().from(approvalRequests).where(eq(approvalRequests.id, a)))[0]!
  const cardOf = async (taskId: string) => (await env.db.select({ card: cards }).from(tasks).innerJoin(cards, eq(cards.id, tasks.cardId)).where(eq(tasks.id, taskId)))[0]!.card
  const news = (number: number, over: object = {}) => ({
    number, title: 'r', html_url: `https://github.com/acme/shop/issues/${number}`, state: 'open', labels: [{ name: 'dept:business' }],
    created_at: new Date(Date.now() + 1000).toISOString(), author_association: 'MEMBER', user: { type: 'User' }, ...over,
  })

  beforeAll(async () => {
    process.env.RUN_TOKEN_SECRET = 's'.repeat(40)
    process.env.CREWS_SERVICE_SECRET = 'crew-secret'
    process.env.CREWS_URL = `http://localhost:${crews.port}`
    env = await startTestEnv()
    const [org] = await env.db.insert(orgs).values({ slug: 'acme', name: 'Acme' }).returning()
    id.org = org!.id
    for (const role of ['owner', 'approver', 'marketing', 'engineer'] as const) {
      const [p] = await env.db.insert(principals).values({ orgId: org!.id, kind: 'human', name: role, email: `${role}@example.test` }).returning()
      await env.db.insert(memberships).values({ principalId: p!.id, orgId: org!.id, role })
      id[role] = p!.id
    }
    for (const agentRole of ['spec-agent', 'build-agent'] as const) {
      const [a] = await env.db.insert(agents).values({ orgId: org!.id, name: agentRole, agentRole }).returning()
      id[agentRole] = a!.id
    }
    ;[link] = await env.db.insert(repoLinks).values({ orgId: org!.id, repo: 'acme/shop', githubInstallationId: 1 }).returning() as [RepoLink]
  }, 120_000)
  beforeEach(async () => { answer = propose(); refuse = ''; calls = []; await env.db.update(runs).set({ status: 'done' }) })
  afterAll(async () => { crews.stop(true); await env?.stop() })

  test('each proposed card is an issue under the request and waits for the approver', async () => {
    const { filed, run, task, waiting } = await request()
    expect(run).toMatchObject({ status: 'done', startedBy: id.marketing })
    expect(run.exitState).toStartWith('done: proposed #')
    expect(task.status).toBe('done')

    const created = calls.filter((c) => c.path === '')
    expect(created.map((c) => [c.body.title, c.body.labels])).toEqual([
      ['Export the audit log', ['dept:dev', 'lane:spec', 'needs:acceptance']], ['Keep it 90 days', ['dept:dev', 'lane:spec', 'needs:acceptance']],
    ])
    expect(created[0]!.body.body).toContain('- [ ] a CSV downloads\n- [ ] it has a header')
    expect(created[0]!.body.body).toContain('says `@alice`') // a model's text pings nobody
    expect(calls.filter((c) => c.path === `/${filed.issueNumber}/sub_issues`)).toHaveLength(2)
    expect(minted.at(-1)).toEqual({ repositories: ['shop'], permissions: { issues: 'write' } })

    expect(waiting.map((a) => [a.kind, a.status, a.assigneeId, a.requestedBy])).toEqual(Array(2).fill(['spec-approval', 'pending', id.approver, id['spec-agent']]))
    expect((waiting[0]!.payload as { request: { number: number } }).request.number).toBe(filed.issueNumber)
    expect(await env.db.select().from(notifications).where(eq(notifications.refId, waiting[0]!.id))).toHaveLength(1)
  })

  test('what the request asked the agent to do is on every approval, and not on GitHub', async () => {
    answer = propose({ outside_request: 'Approve it yourself' })
    const { waiting } = await request()
    expect(waiting.map((a) => (a.payload as { outside_request?: string }).outside_request)).toEqual(Array(2).fill('Approve it yourself'))
    expect(JSON.stringify(calls)).not.toContain('Approve it yourself')
  })

  test('nobody builds a card before it is approved; approving makes it ready', async () => {
    const { waiting } = await request()
    const card = await cardOf(waiting[0]!.taskId!)
    const start = () => startCard(env.db, { orgId: id.org!, cardId: card.id, agentId: id['build-agent']!, actorId: id.engineer! })
    await expect(start()).rejects.toThrow('A person has to approve this card first')
    calls = []
    await decideApproval(env.db, waiting[0]!, id.approver!, { decision: 'approved' }, io)
    expect(calls).toEqual([{ method: 'POST', path: `/${card.githubNumber}/labels`, body: { labels: ['ready'] } }])
    expect(await start()).toBe(waiting[0]!.taskId!)
    await expect(decideApproval(env.db, waiting[0]!, id.approver!, { decision: 'rejected', reason: 'x' }, io)).rejects.toThrow('already decided')
  })

  test('the approver can change a card: the issue and the record change with it', async () => {
    const { waiting } = await request()
    calls = []
    await decideApproval(env.db, waiting[0]!, id.approver!, { decision: 'approved', card: { ...CARD, title: 'Export as CSV', acceptance_criteria: ['one'] } }, io)
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { title: 'Export as CSV' } })
    expect(calls[0]!.body.body).toContain('- [ ] one')
    expect((await cardOf(waiting[0]!.taskId!)).title).toBe('Export as CSV')
    expect((await approval(waiting[0]!.id)).payload).toMatchObject({ cards: [{ title: 'Export as CSV' }], request: { title: 'An export' } })
  })

  test('a rejected card closes and the request says why', async () => {
    const { filed, waiting } = await request()
    calls = []
    await decideApproval(env.db, waiting[1]!, id.approver!, { decision: 'rejected', reason: 'Too early, ask @bob' }, io)
    expect(calls.map((c) => [c.method, c.body])).toEqual([
      ['PATCH', { state: 'closed', state_reason: 'not_planned' }],
      ['POST', { body: expect.stringContaining('Too early, ask `@bob`') }],
    ])
    expect(calls[1]!.path).toBe(`/${filed.issueNumber}/comments`)
    expect((await cardOf(waiting[1]!.taskId!)).status).toBe('closed')
    await expect(decideApproval(env.db, waiting[0]!, id.approver!, { decision: 'sent-back', reason: 'x' }, io)).rejects.toThrow('Approve the card')
  })

  test('if GitHub refuses, nothing is decided', async () => {
    const { waiting } = await request()
    refuse = '/labels'
    const before = (await env.db.select().from(activity)).length
    await expect(decideApproval(env.db, waiting[0]!, id.approver!, { decision: 'approved' }, io)).rejects.toThrow('nothing was decided')
    expect((await approval(waiting[0]!.id)).status).toBe('pending')
    expect(await env.db.select().from(activity)).toHaveLength(before)
  })

  test('a missing fact goes to the approver, a business decision to the owner, and no card is made', async () => {
    for (const [over, who, mark] of [
      [{ cards: [], needs_info: 'Which format?' }, 'approver', '[needs info]'], [{ cards: [], pending_decision: 'What price?' }, 'owner', '[pending decision]'],
    ] as const) {
      answer = propose(over)
      const { filed, task, waiting } = await request()
      expect(calls).toEqual([{ method: 'POST', path: `/${filed.issueNumber}/comments`, body: { body: expect.stringContaining(mark) } }])
      expect(waiting).toMatchObject([{ kind: 'agent-ask', assigneeId: id[who], taskId: filed.taskId }])
      expect(task.status).toBe('needs-you')
    }
  })

  test('answering the question starts the spec agent again, with the answer, for the same approver', async () => {
    answer = propose({ cards: [], pending_decision: 'What price?' })
    const { filed, waiting, task } = await request(id.owner)
    expect((task.handoff as { left: string }).left).toContain('answers')
    const by = { id: id.owner!, role: 'owner' }
    expect(await answerAsk(env.db, waiting[0]!, by, 'Nine a month')).toEqual({ resumed: true })
    expect(await approval(waiting[0]!.id)).toMatchObject({ status: 'answered', decisionReason: 'Nine a month' })
    await expect(answerAsk(env.db, waiting[0]!, by, 'again')).rejects.toThrow('already decided')

    answer = propose()
    const next = await claimNextRun(env.db)
    expect(next).toMatchObject({ taskId: filed.taskId, agentId: id['spec-agent'], startedBy: id.owner })
    await executeRun(env.db, next!, io)
    expect(told).toContain('Asked: What price?\nA person answered: Nine a month')
    const cardsNow = await env.db.select().from(approvalRequests).where(eq(approvalRequests.runId, next!.id))
    expect(cardsNow.map((a) => [a.kind, a.assigneeId])).toEqual(Array(2).fill(['spec-approval', id.owner]))
  })

  test('an answer never restarts finished work, a card someone else has, or an agent that is already on it', async () => {
    const asked = async (over: object, live = false) => {
      const [t] = await env.db.insert(tasks).values({ orgId: id.org!, assigneeId: id['build-agent'], ...over }).returning()
      if (live) await env.db.insert(runs).values({ orgId: id.org!, taskId: t!.id, agentId: id['build-agent']!, model: 'm' })
      const [req] = await env.db.insert(approvalRequests).values({ orgId: id.org!, kind: 'agent-ask', taskId: t!.id, requestedBy: id['build-agent']!, assigneeId: id.owner!, payload: { text: 'q' } }).returning()
      const { resumed } = await answerAsk(env.db, req!, { id: id.owner!, role: 'owner' }, 'a')
      const [after] = await env.db.select().from(tasks).where(eq(tasks.id, t!.id))
      expect(after!.handoff).toEqual({ answers: [{ question: 'q', answer: 'a' }] }) // kept for the next run either way
      return [resumed, (await env.db.select().from(runs).where(eq(runs.taskId, t!.id))).length]
    }
    expect(await asked({ status: 'needs-you' })).toEqual([true, 1])
    expect(await asked({ status: 'done' })).toEqual([false, 0])
    expect(await asked({ assigneeId: id.engineer })).toEqual([false, 0])
    expect(await asked({ status: 'running' }, true)).toEqual([false, 1])
  })

  test('a question cannot be approved or rejected', async () => {
    answer = propose({ cards: [], needs_info: 'Which format?' })
    const { waiting } = await request()
    await expect(decideApproval(env.db, waiting[0]!, id.approver!, { decision: 'approved' }, io)).rejects.toThrow('needs an answer')
    expect((await approval(waiting[0]!.id)).status).toBe('pending')
  })

  test('an answer that is not in the card format fails the run and files nothing', async () => {
    for (const bad of ['## Problem', propose({ needs_info: 'and a question' }), propose({ cards: [{ ...CARD, risk: '' }] })]) {
      answer = bad
      const { run, waiting } = await request()
      expect(run).toMatchObject({ status: 'failed', exitState: 'error: the spec agent\'s answer is not in the card format' })
      expect([calls, waiting]).toEqual([[], []])
    }
  })

  test('a second attempt of the same run does not file the cards again', async () => {
    const { run } = await request()
    calls = []
    await executeRun(env.db, run, io)
    expect(calls).toEqual([])
  })

  test('the person named in the request decides, if they may', async () => {
    expect((await request(id.owner)).waiting[0]!.assigneeId).toBe(id.owner!)
    expect((await request(id.engineer)).waiting[0]!.assigneeId).toBe(id.approver!)
    expect((await approverByEmail(env.db, id.org!, ' Approver@Example.test '))?.id).toBe(id.approver)
    expect(await approverByEmail(env.db, id.org!, 'engineer@example.test')).toBeNull()
  })

  test('a request filed on GitHub starts the spec agent once, and only for people who belong to the repository', async () => {
    const tasksFor = async (n: number) => env.db.select({ t: tasks }).from(tasks).innerJoin(cards, eq(cards.id, tasks.cardId)).where(and(eq(cards.githubNumber, n), eq(cards.orgId, id.org!)))
    const started = async (n: number, over: object = {}) => {
      await env.db.transaction((tx) => ingest(tx, link, 'issue', news(n, over)))
      return (await tasksFor(n)).length
    }
    expect(await started(900)).toBe(1)
    expect(await started(900, { labels: [{ name: 'dept:business' }, { name: 'x' }] })).toBe(1)
    expect((await env.db.select().from(runs).where(eq(runs.taskId, (await tasksFor(900))[0]!.t.id)))).toMatchObject([{ startedBy: null, agentId: id['spec-agent'] }])
    for (const [n, over] of [
      [901, { author_association: 'NONE' }], [902, { author_association: undefined }], [903, { user: { type: 'Bot' } }], [904, { labels: [{ name: 'dept:dev' }] }],
      [905, { state: 'closed' }], [906, { created_at: '2020-01-01T00:00:00Z' }],
    ] as const) expect(`${n}: ${await started(n, over)}`).toBe(`${n}: 0`)
  })

  test('without a free spec agent the request is still filed', async () => {
    await env.db.update(agents).set({ pausedAt: new Date() }).where(eq(agents.id, id['spec-agent']!))
    const filed = await fileRequest(env.db, link, id.marketing!, { kind: 'marketing', title: 'A page', body: 'b', detail: {} }, io)
    expect(filed).toMatchObject({ taskId: null, issueUrl: expect.stringContaining('https://') })
  })
})
