import { and, eq } from 'drizzle-orm'
import { memberships, orgs, principals } from '../db/schema'

export interface Member { orgId: string; principalId: string; role: string }

export interface AgentMember extends Member { name: string }

// An agent principal's membership, resolved from a verified agent token. The slug, the token's org and the
// principal must all agree, so a token for org A can never reach org B.
export async function findAgentMember(
  db: any,
  claims: { orgId: string; principalId: string },
  slug: string,
): Promise<AgentMember | null> {
  const [row] = await db
    .select({ orgId: memberships.orgId, principalId: memberships.principalId, role: memberships.role, name: principals.name })
    .from(memberships)
    .innerJoin(principals, eq(principals.id, memberships.principalId))
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(
      eq(orgs.slug, slug),
      eq(orgs.id, claims.orgId),
      eq(principals.id, claims.principalId),
      eq(principals.kind, 'agent'),
    ))
    .limit(1)
  return row ?? null
}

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
