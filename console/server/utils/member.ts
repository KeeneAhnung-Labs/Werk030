import { and, eq } from 'drizzle-orm'
import { memberships, orgs, principals, type Agent } from '../db/schema'

/**
 * Makes a roster agent a member of its org, under its own agent role (FBR-45). Called on hiring, and again whenever
 * it gets a task, for agents hired before that. All it allows: run tasks assigned to it (workers/queue.ts) and send
 * messages about them (agent-messages.ts).
 */
export async function ensureAgentPrincipal(
  db: any, agent: Pick<Agent, 'id' | 'orgId' | 'name' | 'agentRole' | 'accountableHumanId'>,
): Promise<void> {
  const { id, orgId, name, agentRole, accountableHumanId } = agent
  await db.insert(principals).values({ id, orgId, kind: 'agent', name, agentRole, accountableHumanId }).onConflictDoNothing()
  await db.insert(memberships).values({ principalId: id, orgId, role: agentRole }).onConflictDoNothing()
}

/** Retiring ends the agent's access at once, its messages token included. Its principal stays, for the audit log. */
export async function removeAgentMember(db: any, agent: Pick<Agent, 'id' | 'orgId'>): Promise<void> {
  await db.delete(memberships).where(and(eq(memberships.principalId, agent.id), eq(memberships.orgId, agent.orgId)))
}

/** Is this principal in this org, and of this kind when one is given? For ids that come from a request body. */
export async function isMember(db: any, orgId: string, principalId: string, kind?: 'human'): Promise<boolean> {
  const [row] = await db.select({ id: principals.id }).from(principals)
    .innerJoin(memberships, eq(memberships.principalId, principals.id))
    .where(and(eq(principals.id, principalId), kind && eq(principals.kind, kind), eq(memberships.orgId, orgId)))
  return !!row
}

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
