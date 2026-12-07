// Every routine kind in schema.ts can be stored: `routines_kind_check` is hand-written SQL that db:generate cannot see.
import { test, expect, beforeAll, beforeEach, afterAll, describe } from 'bun:test'
import { and, eq } from 'drizzle-orm'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { fireRoutines } from '../../workers/routines'
import { activity, agents, orgs, routines, tasks } from '../../server/db/schema'

let env: TestEnv
let orgId: string

beforeAll(async () => {
  if (noDocker) return
  env = await startTestEnv()
  const [org] = await env.db.insert(orgs).values({ slug: 'routines-int', name: 'Routines Org' }).returning()
  orgId = org!.id
}, 90_000)

afterAll(async () => { await env?.stop() })

describe.skipIf(noDocker)('routine kinds (real DB)', () => {
  test.each(routines.kind.enumValues)('%s can be stored', async (kind) => {
    const [routine] = await env.db.insert(routines).values({ orgId, name: kind, kind }).returning()
    expect(routine!.kind).toBe(kind)
  })
})

describe.skipIf(noDocker)('routine scheduler (real DB)', () => {
  const past = () => new Date(Date.now() - 60_000)
  const fire = () => fireRoutines(env.db as unknown as Parameters<typeof fireRoutines>[0])
  const row = async (id: string) => (await env.db.select().from(routines).where(eq(routines.id, id)))[0]!
  const tasksOf = (agentId: string) => env.db.select().from(tasks).where(eq(tasks.assigneeId, agentId))

  /** A due routine with its own roster agent, hired the way the API does it: no principal row. */
  async function due(values: Partial<typeof routines.$inferInsert> = {}, paused = false) {
    const [agent] = await env.db.insert(agents).values({ orgId, name: 'M', agentRole: 'marketing-agent', pausedAt: paused ? new Date() : null }).returning()
    const [routine] = await env.db.insert(routines)
      .values({ orgId, name: 'r', kind: 'cron', cronExpr: '0 8 * * 1', agentId: agent!.id, nextFireAt: past(), ...values }).returning()
    return { id: routine!.id, agentId: agent!.id }
  }

  beforeEach(async () => { await env.db.delete(routines) })

  test('a due routine of each timed kind fires once, even with two workers', async () => {
    const all = []
    for (const kind of routines.kind.enumValues.filter(k => k !== 'webhook')) all.push(await due({ kind }))
    await Promise.all([fire(), fire()])
    await fire()
    for (const r of all) {
      const [task, ...extra] = await tasksOf(r.agentId)
      expect(task!.status).toBe('pending')
      expect(extra).toEqual([])
      const log = await env.db.select().from(activity).where(and(eq(activity.targetId, r.id), eq(activity.action, 'routine.fired')))
      expect(log.map(a => a.actorId)).toEqual([r.agentId])
      expect((await row(r.id)).nextFireAt!.getTime()).toBeGreaterThan(Date.now())
    }
  })

  test('webhook, agentless and paused-agent routines create no task', async () => {
    const webhook = await due({ kind: 'webhook', cronExpr: null, nextFireAt: null })
    await due({ agentId: null })
    const paused = await due({}, true)
    const before = (await env.db.select().from(tasks)).length
    await fire()
    expect((await env.db.select().from(tasks)).length).toBe(before)
    expect((await row(webhook.id)).nextFireAt).toBeNull()
    expect((await row(paused.id)).nextFireAt!.getTime()).toBeGreaterThan(Date.now())
  })

  test('a new routine is scheduled, not fired', async () => {
    const r = await due({ nextFireAt: null })
    await fire()
    expect(await tasksOf(r.agentId)).toEqual([])
    expect((await row(r.id)).nextFireAt!.getUTCDay()).toBe(1)
  })

  test('a routine that fails does not block the others', async () => {
    const broken = await due({ cronExpr: 'not a schedule' })
    const good = await due()
    await fire()
    expect(await tasksOf(broken.agentId)).toEqual([])
    expect((await tasksOf(good.agentId)).length).toBe(1)
  })
})
