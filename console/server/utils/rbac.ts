import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { useDb } from '../db'
import { memberships } from '../db/schema'

// Throws 403 if the session principal has no membership in this org (or none of the roles, when any are given).
export async function requireOrgMember(event: H3Event, orgId: string, ...roles: string[]): Promise<void> {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const db = useDb()
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.principalId, session.principalId), eq(memberships.orgId, orgId)))
  if (!row) throw createError({ status: 403 })
  if (roles.length && !roles.includes(row.role)) throw createError({ status: 403 })
}
