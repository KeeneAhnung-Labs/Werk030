// FBR-44: pause all agents in this org
import { eq } from 'drizzle-orm'
import { useDb } from '../../../db'
import { orgs, agents, activity } from '../../../db/schema'
import { requireOrgMember } from '../../../utils/rbac'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id, 'owner')
    await db.update(agents).set({ pausedAt: new Date() }).where(eq(agents.orgId, org.id))
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'org.paused', targetType: 'org', targetId: org.id, detail: {},
    })
    return { ok: true }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
