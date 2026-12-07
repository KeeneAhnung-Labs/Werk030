// Real-DB RBAC: membership query that backs requireOrgMember()
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { eq, and } from 'drizzle-orm'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { orgs, principals, memberships } from '../../server/db/schema'

let env: TestEnv
let orgId: string
let memberId: string
let strangerId: string

beforeAll(async () => {
  if (noDocker) return
  env = await startTestEnv()
  const [org] = await env.db.insert(orgs).values({ slug: 'rbac-int', name: 'RBAC Org' }).returning()
  orgId = org.id
  const [member] = await env.db.insert(principals).values({ orgId, kind: 'human', name: 'Alice', email: 'alice@test.com' }).returning()
  memberId = member.id
  const [stranger] = await env.db.insert(principals).values({ orgId, kind: 'human', name: 'Bob', email: 'bob@test.com' }).returning()
  strangerId = stranger.id
  await env.db.insert(memberships).values({ principalId: memberId, orgId, role: 'engineer' })
}, 60_000)

afterAll(async () => { await env?.stop() })

describe.skipIf(noDocker)('RBAC membership (real DB)', () => {
  test('member row exists with correct role', async () => {
    const rows = await env.db.select().from(memberships)
      .where(and(eq(memberships.principalId, memberId), eq(memberships.orgId, orgId)))
    expect(rows.length).toBe(1)
    expect(rows[0].role).toBe('engineer')
  })

  test('stranger has no membership row → 403 path', async () => {
    const rows = await env.db.select().from(memberships)
      .where(and(eq(memberships.principalId, strangerId), eq(memberships.orgId, orgId)))
    expect(rows.length).toBe(0)
  })

  test('engineer is not owner → owner-only routes blocked', async () => {
    const [row] = await env.db.select({ role: memberships.role }).from(memberships)
      .where(and(eq(memberships.principalId, memberId), eq(memberships.orgId, orgId)))
    expect(row.role).not.toBe('owner')
  })
})
