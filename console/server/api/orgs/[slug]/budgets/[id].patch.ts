import { eq, and } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, budgets } from '../../../../db/schema'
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
    await requireOrgMember(event, org.id, 'owner')
    const patch: Record<string, unknown> = { updatedAt: new Date() }
    if (parsed.data.limitUsd !== undefined) patch.limitUsd = String(parsed.data.limitUsd)
    if (parsed.data.warningThresholdPct !== undefined) patch.warningThresholdPct = parsed.data.warningThresholdPct
    const [updated] = await db.update(budgets).set(patch)
      .where(and(eq(budgets.id, event.context.params!.id as string), eq(budgets.orgId, org.id)))
      .returning()
    if (!updated) throw createError({ status: 404 })
    return updated
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
