import { eq, and } from 'drizzle-orm'
import { useDb } from '../../../../../db'
import { orgs, agents, activity } from '../../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const [agent] = await db.update(agents)
      .set({ pausedAt: new Date() })
      .where(and(eq(agents.id, event.context.params!.id as string), eq(agents.orgId, org.id)))
      .returning()
    if (!agent) throw createError({ status: 404 })
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'agent.paused', targetType: 'agent', targetId: agent.id, detail: {},
    })
    return agent
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
