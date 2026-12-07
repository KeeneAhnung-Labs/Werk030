// Every routine kind in schema.ts can be stored: `routines_kind_check` is hand-written SQL that db:generate cannot see.
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { orgs, routines } from '../../server/db/schema'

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
