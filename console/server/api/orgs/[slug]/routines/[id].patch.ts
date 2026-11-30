import { eq, and } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, routines } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const body = await readBody<{ enabled: boolean }>(event)
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const [updated] = await db.update(routines)
      .set({ enabled: body.enabled })
      .where(and(eq(routines.id, event.context.params!.id as string), eq(routines.orgId, org.id)))
      .returning()
    if (!updated) throw createError({ status: 404 })
    return updated
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
