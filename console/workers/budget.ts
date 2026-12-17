// Budget enforcement: check and record spend against org/agent budgets (FBR-51, FNFR-51)
import { eq, and, or, sql } from 'drizzle-orm'
import type { Db } from '../server/db/index'
import { budgets, budgetSpend } from '../server/db/schema'

type BudgetStatus = 'ok' | 'warning' | 'hard-stop'

function periodBounds(period: 'daily' | 'monthly'): { start: string; end: string } {
  const now = new Date()
  if (period === 'daily') {
    const d = now.toISOString().slice(0, 10)
    return { start: d, end: d }
  }
  // monthly: first to last day of current month
  const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10)
  return { start, end }
}

function severity(ratio: number, warningPct: number): BudgetStatus {
  if (ratio >= 1.0) return 'hard-stop'
  if (ratio >= warningPct / 100) return 'warning'
  return 'ok'
}

function worst(a: BudgetStatus, b: BudgetStatus): BudgetStatus {
  const rank = { 'ok': 0, 'warning': 1, 'hard-stop': 2 } as const
  return rank[a] >= rank[b] ? a : b
}

export async function checkBudget(
  db: Pick<Db, 'select'>,
  orgId: string,
  agentId: string,
): Promise<BudgetStatus> {
  const rows = await db.select().from(budgets).where(
    or(
      and(eq(budgets.scope, 'org'), eq(budgets.orgId, orgId)),
      and(eq(budgets.scope, 'agent'), eq(budgets.agentId, agentId)),
    ),
  )
  if (!rows.length) return 'ok'

  let result: BudgetStatus = 'ok'
  for (const b of rows) {
    const { start } = periodBounds(b.period as 'daily' | 'monthly')
    const [spend] = await db
      .select({ total: budgetSpend.spendUsd })
      .from(budgetSpend)
      .where(and(eq(budgetSpend.budgetId, b.id), eq(budgetSpend.periodStart, start)))
    const spent = parseFloat(String(spend?.total ?? '0'))
    const limit = parseFloat(String(b.limitUsd))
    result = worst(result, severity(spent / limit, b.warningThresholdPct))
    if (result === 'hard-stop') return 'hard-stop'
  }
  return result
}

/** The org's own limits and what is spent of them in this day or month. */
export async function orgBudgets(db: Pick<Db, 'select'>, orgId: string): Promise<Array<{ period: string; spentUsd: number; limitUsd: number }>> {
  const rows = await db.select().from(budgets).where(and(eq(budgets.orgId, orgId), eq(budgets.scope, 'org')))
  return Promise.all(rows.map(async (b) => {
    const [spend] = await db.select({ total: budgetSpend.spendUsd }).from(budgetSpend)
      .where(and(eq(budgetSpend.budgetId, b.id), eq(budgetSpend.periodStart, periodBounds(b.period).start)))
    return { period: b.period, spentUsd: Number(spend?.total ?? 0), limitUsd: Number(b.limitUsd) }
  }))
}

export async function recordBudgetSpend(
  db: Db,
  orgId: string,
  agentId: string,
  costUsd: number,
): Promise<void> {
  if (costUsd <= 0) return
  const rows = await db.select().from(budgets).where(
    or(
      and(eq(budgets.scope, 'org'), eq(budgets.orgId, orgId)),
      and(eq(budgets.scope, 'agent'), eq(budgets.agentId, agentId)),
    ),
  )
  for (const b of rows) {
    const { start, end } = periodBounds(b.period as 'daily' | 'monthly')
    await db.execute(sql`
      INSERT INTO budget_spend (budget_id, period_start, period_end, spend_usd)
      VALUES (${b.id}, ${start}, ${end}, ${costUsd})
      ON CONFLICT (budget_id, period_start) DO UPDATE
      SET spend_usd = budget_spend.spend_usd + EXCLUDED.spend_usd
    `)
  }
}
