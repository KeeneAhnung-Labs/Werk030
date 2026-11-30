import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { agents, activity, orgs } from '../../../../db/schema'

const body = z.object({
  model: z.string().optional(),
  skills: z.array(z.string()).optional(),
  budgetDailyUsd: z.number().positive().nullable().optional(),
  pausedAt: z.string().datetime().nullable().optional(),
}).strict()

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
    const agentId = event.context.params!.id as string
    const [before] = await db.select().from(agents).where(eq(agents.id, agentId))
    if (!before || before.orgId !== org.id) throw createError({ status: 404 })
    const patch: Record<string, unknown> = {}
    if (parsed.data.model !== undefined) patch.model = parsed.data.model
    if (parsed.data.skills !== undefined) patch.skills = parsed.data.skills
    if (parsed.data.budgetDailyUsd !== undefined)
      patch.budgetDailyUsd = parsed.data.budgetDailyUsd === null ? null : String(parsed.data.budgetDailyUsd)
    if (parsed.data.pausedAt !== undefined)
      patch.pausedAt = parsed.data.pausedAt ? new Date(parsed.data.pausedAt) : null
    const [updated] = await db.update(agents).set(patch).where(eq(agents.id, agentId)).returning()
    // Record old value for undo (FBR-47)
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'agent.updated', targetType: 'agent', targetId: agentId,
      detail: { before: { model: before.model, skills: before.skills, budgetDailyUsd: before.budgetDailyUsd, pausedAt: before.pausedAt }, patch },
    })
    return updated
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
