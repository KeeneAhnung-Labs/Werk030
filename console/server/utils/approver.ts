// Who decides about a request's cards (BRD §4.3): the person the request names, else the org's approver, else its owner.
import { and, asc, eq } from 'drizzle-orm'
import { memberships, principals } from '../db/schema'
import type { Db } from '../db'
import { canDecide } from './access'

export interface Decider { id: string; email: string | null }

async function people(db: Pick<Db, 'select'>, orgId: string) {
  const rows = await db.select({ id: principals.id, email: principals.email, role: memberships.role }).from(memberships)
    .innerJoin(principals, eq(principals.id, memberships.principalId))
    .where(and(eq(memberships.orgId, orgId), eq(principals.kind, 'human'))).orderBy(asc(memberships.createdAt))
  return rows.filter((p) => canDecide(p.role, 'spec-approval'))
}

export async function approverFor(db: Pick<Db, 'select'>, orgId: string, named?: string | null): Promise<Decider | null> {
  const all = await people(db, orgId)
  return all.find((p) => p.id === named) ?? all.find((p) => p.role === 'approver') ?? all[0] ?? null
}

/** A business decision goes to the owner (FBR-15). */
export async function ownerOf(db: Pick<Db, 'select'>, orgId: string): Promise<Decider | null> {
  return (await people(db, orgId)).find((p) => p.role === 'owner') ?? null
}

/** The address typed in the request form, as a member who may approve cards. */
export async function approverByEmail(db: Pick<Db, 'select'>, orgId: string, email: string): Promise<Decider | null> {
  return (await people(db, orgId)).find((p) => p.email?.toLowerCase() === email.trim().toLowerCase()) ?? null
}
