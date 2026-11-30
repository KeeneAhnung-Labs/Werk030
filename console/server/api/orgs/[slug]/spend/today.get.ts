import { eq, and } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { dailySpend, orgs } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const today = new Date().toISOString().slice(0, 10)
    const [row] = await db.select({ spendUsd: dailySpend.spendUsd })
      .from(dailySpend).where(and(eq(dailySpend.orgId, org.id), eq(dailySpend.date, today)))
    const cap = parseFloat(process.env.GLOBAL_DAILY_SPEND_CAP_USD ?? '50')
    const spent = parseFloat(String(row?.spendUsd ?? '0'))
    return { date: today, spend_usd: spent, cap_usd: cap, over: spent >= cap }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
