// Who decides about a request's cards (BRD §4.3): the person the request names, else the org's approver, else its owner.
import { and, asc, eq, ne } from 'drizzle-orm'
import { memberships, principals } from '../db/schema'
import type { Db } from '../db'
import { canDecide } from './access'

export interface Decider { id: string; email: string | null }

async function people(db: Pick<Db, 'select'>, orgId: string, kind = 'spec-approval') {
  const rows = await db.select({ id: principals.id, email: principals.email, role: memberships.role }).from(memberships)
    .innerJoin(principals, eq(principals.id, memberships.principalId))
    .where(and(eq(memberships.orgId, orgId), eq(principals.kind, 'human'))).orderBy(asc(memberships.createdAt))
  return rows.filter((p) => canDecide(p.role, kind))
}

export async function approverFor(db: Pick<Db, 'select'>, orgId: string, named?: string | null): Promise<Decider | null> {
  const all = await people(db, orgId)
  return all.find((p) => p.id === named) ?? all.find((p) => p.role === 'approver') ?? all[0] ?? null
}

/** Launch drafts: the person who had them before, else marketing, else the owner. */
export async function launchReviewer(db: Pick<Db, 'select'>, orgId: string, before?: string | null): Promise<Decider | null> {
  const all = await people(db, orgId, 'launch-review')
  return all.find((p) => p.id === before) ?? all.find((p) => p.role === 'marketing') ?? all[0] ?? null
}

/** A business decision goes to the owner (FBR-15). */
export async function ownerOf(db: Pick<Db, 'select'>, orgId: string): Promise<Decider | null> {
  return (await people(db, orgId)).find((p) => p.role === 'owner') ?? null
}

/** The address typed in the request form, as a member who may approve cards. */
export async function approverByEmail(db: Pick<Db, 'select'>, orgId: string, email: string): Promise<Decider | null> {
  return (await people(db, orgId)).find((p) => p.email?.toLowerCase() === email.trim().toLowerCase()) ?? null
}

/** Who asks: the first candidate, else anyone but the person who decides. Nobody can decide their own request. */
export async function requesterFor(
  tx: Pick<Db, 'select'>, orgId: string, approverId: string, candidates: Array<string | null | undefined>,
): Promise<string | null> {
  const known = candidates.find((id) => id && id !== approverId)
  if (known) return known
  const [other] = await tx.select({ id: memberships.principalId }).from(memberships)
    .where(and(eq(memberships.orgId, orgId), ne(memberships.principalId, approverId))).limit(1)
  return other?.id ?? null
}
