// FBR-47: One-action undo — reverts the most recent agent.updated activity for this agent
import { eq, and, desc } from 'drizzle-orm'
import { useDb } from '../../../../../db'
import { agents, activity, orgs } from '../../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs)
      .where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)

    const agentId = event.context.params!.id as string
    const [agent] = await db.select().from(agents).where(eq(agents.id, agentId))
    if (!agent || agent.orgId !== org.id) throw createError({ status: 404 })

    // Find the most recent agent.updated for this agent
    const [last] = await db.select().from(activity)
      .where(and(eq(activity.orgId, org.id), eq(activity.targetId, agentId), eq(activity.action, 'agent.updated')))
      .orderBy(desc(activity.createdAt))
      .limit(1)

    if (!last) throw createError({ status: 404, message: 'No change to undo' })

    type ActivityDetail = { before?: { model?: string; skills?: string[]; budgetDailyUsd?: string | null; pausedAt?: string | null } }
    const detail = last.detail as ActivityDetail
    const before = detail?.before
    if (!before) throw createError({ status: 409, message: 'Activity has no undo snapshot' })

    const restore: Record<string, unknown> = {}
    if (before.model !== undefined) restore.model = before.model
    if (before.skills !== undefined) restore.skills = before.skills
    if (before.budgetDailyUsd !== undefined) restore.budgetDailyUsd = before.budgetDailyUsd
    if (before.pausedAt !== undefined) restore.pausedAt = before.pausedAt ? new Date(before.pausedAt) : null

    const [restored] = await db.update(agents).set(restore).where(eq(agents.id, agentId)).returning()

    // Record the undo itself
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'agent.undone', targetType: 'agent', targetId: agentId,
      detail: { restored, undidActivityId: last.id },
    })

    return { ok: true, restored }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
