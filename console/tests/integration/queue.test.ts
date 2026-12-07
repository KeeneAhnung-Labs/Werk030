// Queue admission: paused-agent and concurrent-cap checks with real DB
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { eq, sql } from 'drizzle-orm'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { admissionCheck } from '../../workers/queue'
import { orgs, agents, tasks, runs, cards, repoLinks } from '../../server/db/schema'
import type { Run } from '../../server/db/schema'

let env: TestEnv
let run: Run

beforeAll(async () => {
  if (noDocker) return
  env = await startTestEnv()
  const [org] = await env.db.insert(orgs).values({ slug: 'queue-int', name: 'Queue Org' }).returning()
  const [agent] = await env.db.insert(agents).values({ orgId: org.id, name: 'A', agentRole: 'build-agent' }).returning()
  const [repoLink] = await env.db.insert(repoLinks).values({ orgId: org.id, repo: 'x/y', githubInstallationId: 1 }).returning()
  const [card] = await env.db.insert(cards).values({ orgId: org.id, repoLinkId: repoLink.id, githubNumber: 1, kind: 'issue', title: 'T', url: 'http://x' }).returning()
  const [task] = await env.db.insert(tasks).values({ orgId: org.id, cardId: card.id }).returning()
  const [r] = await env.db.insert(runs).values({
    orgId: org.id, taskId: task.id, agentId: agent.id, model: 'claude-sonnet-4-6', status: 'queued',
  }).returning()
  run = r
}, 90_000)

afterAll(async () => { await env?.stop() })

describe.skipIf(noDocker)('queue admission (real DB)', () => {
  test('active agent → allowed', async () => {
    const result = await admissionCheck(env.db, run)
    expect(result.allowed).toBe(true)
  })

  test('paused agent → blocked', async () => {
    await env.db.update(agents).set({ pausedAt: new Date() }).where(eq(agents.id, run.agentId))
    const result = await admissionCheck(env.db, run)
    expect(result.allowed).toBe(false)
    expect(result.reason).toContain('paused')
    // restore
    await env.db.update(agents).set({ pausedAt: null }).where(eq(agents.id, run.agentId))
  })
})
