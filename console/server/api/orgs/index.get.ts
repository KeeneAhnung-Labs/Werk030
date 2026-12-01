import { and, eq } from 'drizzle-orm'
import { useDb } from '../../db'
import { memberships, orgs, principals } from '../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ statusCode: 401 })

  try {
    return await useDb()
      .select({ id: orgs.id, slug: orgs.slug, name: orgs.name, role: memberships.role })
      .from(memberships)
      .innerJoin(orgs, eq(memberships.orgId, orgs.id))
      .innerJoin(principals, eq(principals.id, memberships.principalId))
      .where(and(eq(principals.zitadelId, session.zitadelId), eq(principals.kind, 'human')))
  } catch {
    return { _degraded: true }
  }
})
