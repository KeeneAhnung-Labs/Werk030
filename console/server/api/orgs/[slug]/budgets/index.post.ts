import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, budgets, activity, agents } from '../../../../db/schema'
import { requireOrgMember } from '../../../../utils/rbac'

const body = z.object({
  scope: z.enum(['org', 'agent']),
  agentId: z.string().uuid().optional(),
  limitUsd: z.number().positive(),
  warningThresholdPct: z.number().int().min(1).max(99).default(80),
  period: z.enum(['daily', 'monthly']).default('monthly'),
}).refine((b) => (b.scope === 'agent') === !!b.agentId, 'An agent budget names its agent; an organization budget names none')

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
    if (parsed.data.agentId) {
      const [a] = await db.select({ id: agents.id }).from(agents)
        .where(and(eq(agents.id, parsed.data.agentId), eq(agents.orgId, org.id)))
      if (!a) throw createError({ statusCode: 422, message: 'Agent not found in this org' })
    }
    const [budget] = await db.insert(budgets).values({
      orgId: org.id,
      scope: parsed.data.scope,
      agentId: parsed.data.agentId ?? null,
      limitUsd: String(parsed.data.limitUsd),
      warningThresholdPct: parsed.data.warningThresholdPct,
      period: parsed.data.period,
    }).returning()
    if (!budget) throw createError({ status: 500, message: 'Insert failed' })
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'budget.created', targetType: 'budget', targetId: budget.id,
      detail: { scope: budget.scope, limitUsd: budget.limitUsd, period: budget.period },
    })
    return budget
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
