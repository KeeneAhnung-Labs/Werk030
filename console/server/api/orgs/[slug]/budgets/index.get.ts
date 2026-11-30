import { eq, and, sql } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, budgets, budgetSpend } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const rows = await db.select().from(budgets).where(eq(budgets.orgId, org.id))
    // Attach current-period spend to each budget
    const result = await Promise.all(rows.map(async (b) => {
      const now = new Date()
      const periodStart = b.period === 'daily'
        ? now.toISOString().slice(0, 10)
        : new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
      const [spend] = await db
        .select({ spendUsd: budgetSpend.spendUsd })
        .from(budgetSpend)
        .where(and(eq(budgetSpend.budgetId, b.id), eq(budgetSpend.periodStart, periodStart)))
      const spentUsd = parseFloat(String(spend?.spendUsd ?? '0'))
      const limitUsd = parseFloat(String(b.limitUsd))
      const pct = limitUsd > 0 ? Math.round((spentUsd / limitUsd) * 100) : 0
      const status = pct >= 100 ? 'stop' : pct >= b.warningThresholdPct ? 'alerta' : 'normal'
      return { ...b, spentUsd, pct, status }
    }))
    return result
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
