import { eq } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { agents, activity, orgs } from '../../../../db/schema'
import { removeAgentMember } from '../../../../utils/member'
import { requireOrgMember } from '../../../../utils/rbac'

// Retire = pause and take away its membership; never hard-delete (FBR-47)
export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    const agentId = event.context.params!.id as string
    const [agent] = await db.select().from(agents).where(eq(agents.id, agentId))
    if (!agent || agent.orgId !== org.id) throw createError({ status: 404 })
    await db.update(agents).set({ pausedAt: new Date() }).where(eq(agents.id, agentId))
    await removeAgentMember(db, agent)
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'agent.retired', targetType: 'agent', targetId: agentId,
      detail: { name: agent.name, role: agent.agentRole },
    })
    return { retired: true }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
