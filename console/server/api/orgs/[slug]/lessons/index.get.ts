import { eq, desc } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, lessons, principals } from '../../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs)
      .where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    return await db.select({
      id: lessons.id, kind: lessons.kind, title: lessons.title,
      body: lessons.body, tags: lessons.tags,
      runId: lessons.runId, createdAt: lessons.createdAt,
      authorName: principals.name,
    })
      .from(lessons)
      .leftJoin(principals, eq(lessons.authorId, principals.id))
      .where(eq(lessons.orgId, org.id))
      .orderBy(desc(lessons.createdAt))
      .limit(100)
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
