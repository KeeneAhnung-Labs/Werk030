// The latest Friday summary (FBR-42): for every member, the sponsor included.
import { and, desc, eq, sql } from 'drizzle-orm'
import { useDb } from '../../../db'
import { orgs, tasks } from '../../../db/schema'

export default defineEventHandler(async (event) => {
  if (!event.context.session) throw createError({ status: 401 })
  try {
    const [row] = await useDb().select({ summary: sql`${tasks.handoff}->'summary'` }).from(tasks).innerJoin(orgs, eq(orgs.id, tasks.orgId))
      .where(and(eq(orgs.slug, event.context.params!.slug as string), sql`${tasks.handoff}->'summary' is not null`)).orderBy(desc(tasks.createdAt)).limit(1)
    return { summary: row?.summary ?? null }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
