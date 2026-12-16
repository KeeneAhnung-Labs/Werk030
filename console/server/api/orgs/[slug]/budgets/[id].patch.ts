import { eq, and } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, budgets } from '../../../../db/schema'
import { logActivity } from '../../../../utils/activity'
import { requireOrgMember } from '../../../../utils/rbac'

const body = z.object({
  limitUsd: z.number().positive().optional(),
  warningThresholdPct: z.number().int().min(1).max(99).optional(),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const data = await readBody(event)
  const parsed = body.safeParse(data)
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id, 'owner', 'engineer') // D1
    const mine = and(eq(budgets.id, event.context.params!.id as string), eq(budgets.orgId, org.id))
    const { limitUsd, warningThresholdPct } = parsed.data
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(budgets).where(mine).for('update')
      if (!before) throw createError({ status: 404 })
      const [updated] = await tx.update(budgets)
        .set({ updatedAt: new Date(), limitUsd: limitUsd === undefined ? undefined : String(limitUsd), warningThresholdPct })
        .where(mine).returning()
      const terms = (b: typeof before) => ({ limitUsd: b.limitUsd, warningThresholdPct: b.warningThresholdPct })
      await logActivity(tx, {
        orgId: org.id, actorId: session.principalId, action: 'budget.changed', targetType: 'budget', targetId: before.id,
        detail: { before: terms(before), after: terms(updated!) },
      })
      return updated
    })
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
