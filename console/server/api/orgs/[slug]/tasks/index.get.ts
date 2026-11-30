import { eq, desc } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { tasks, orgs } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    return await db.select().from(tasks).where(eq(tasks.orgId, org.id)).orderBy(desc(tasks.updatedAt))
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
