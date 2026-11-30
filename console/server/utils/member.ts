import { and, eq } from 'drizzle-orm'
import { memberships, orgs, principals } from '../db/schema'

export interface Member { orgId: string; principalId: string; role: string }

// A signed-in person's membership in one org, resolved from their identity, never from client data.
export async function findMember(
  // drizzle instance: the app's or a test's
  db: any,
  zitadelId: string,
  org: { slug: string } | { id: string },
): Promise<Member | null> {
  const [row] = await db
    .select({ orgId: memberships.orgId, principalId: memberships.principalId, role: memberships.role })
    .from(memberships)
    .innerJoin(principals, eq(principals.id, memberships.principalId))
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(
      eq(principals.zitadelId, zitadelId),
      eq(principals.kind, 'human'),
      'slug' in org ? eq(orgs.slug, org.slug) : eq(orgs.id, org.id),
    ))
    .limit(1)
  return row ?? null
}
