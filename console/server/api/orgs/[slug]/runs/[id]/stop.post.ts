// FNFR-26: preserve worktree/branch/claims — only mark cancelled, do not delete anything
import { eq, and } from 'drizzle-orm'
import { useDb } from '../../../../../db'
import { orgs, runs, activity } from '../../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const [run] = await db.update(runs)
      .set({ status: 'cancelled', exitState: 'stopped-by-user', finishedAt: new Date(), runToken: null })
      .where(and(eq(runs.id, event.context.params!.id as string), eq(runs.orgId, org.id)))
      .returning()
    if (!run) throw createError({ status: 404 })
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'run.stopped', targetType: 'run', targetId: run.id, detail: {},
    })
    return run
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
