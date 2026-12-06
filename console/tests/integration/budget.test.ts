// FNFR-51: fixture budget at 0.01 USD — hard stop at 100%, warning at 80%
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { checkBudget, recordBudgetSpend } from '../../workers/budget'
import { orgs, agents, budgets } from '../../server/db/schema'

let env: TestEnv
let orgId: string
let agentId: string

beforeAll(async () => {
  if (noDocker) return
  env = await startTestEnv()
  const [org] = await env.db.insert(orgs).values({ slug: 'budget-test', name: 'Budget Org' }).returning()
  orgId = org.id
  const [agent] = await env.db.insert(agents).values({ orgId, name: 'Agent', agentRole: 'build-agent' }).returning()
  agentId = agent.id
  await env.db.insert(budgets).values({ orgId, scope: 'org', limitUsd: '0.01', warningThresholdPct: 80, period: 'monthly' })
}, 60_000)

afterAll(async () => { await env?.stop() })

describe.skipIf(noDocker)('budget enforcement (FNFR-51)', () => {
  test('no spend → ok', async () => {
    expect(await checkBudget(env.db, orgId, agentId)).toBe('ok')
  })

  test('80% spend → warning', async () => {
    await recordBudgetSpend(env.db, orgId, agentId, 0.008)
    expect(await checkBudget(env.db, orgId, agentId)).toBe('warning')
  })

  test('100% spend → hard-stop', async () => {
    await recordBudgetSpend(env.db, orgId, agentId, 0.002)
    expect(await checkBudget(env.db, orgId, agentId)).toBe('hard-stop')
  })

  test('over 100% → still hard-stop', async () => {
    await recordBudgetSpend(env.db, orgId, agentId, 0.001)
    expect(await checkBudget(env.db, orgId, agentId)).toBe('hard-stop')
  })
})
