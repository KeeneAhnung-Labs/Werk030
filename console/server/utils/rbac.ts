import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { useDb } from '../db'
import { memberships } from '../db/schema'

// Throws 403 if the session principal has no membership in this org (or wrong role).
export async function requireOrgMember(event: H3Event, orgId: string, requiredRole?: string): Promise<void> {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const db = useDb()
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.principalId, session.principalId), eq(memberships.orgId, orgId)))
  if (!row) throw createError({ status: 403 })
  if (requiredRole && row.role !== requiredRole) throw createError({ status: 403 })
}
