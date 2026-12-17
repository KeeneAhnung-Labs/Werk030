// A merged customer-facing PR asks marketing to review its launch (FBR-30).
import { and, eq, ne, sql } from 'drizzle-orm'
import { approvalRequests, memberships, principals } from '../db/schema'
import type { Db } from '../db'
import { recordNotification, type Note } from './email'

/** One launch review per PR and org, however often GitHub reports the merge (FNFR-22). Returns who to email. */
export async function requestLaunchReview(
  tx: Pick<Db, 'select' | 'insert' | 'execute'>, orgId: string, prUrl: string, title: string,
): Promise<Note[]> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`launch-review:${orgId}:${prUrl}`}))`)
  const [existing] = await tx.select({ id: approvalRequests.id }).from(approvalRequests).where(and(
    eq(approvalRequests.orgId, orgId), eq(approvalRequests.kind, 'launch-review'),
    sql`${approvalRequests.payload}->>'pr_url' = ${prUrl}`,
  ))
  if (existing) return []
  // Find org's first marketing member as assignee
  const [mkt] = await tx.select({ principalId: memberships.principalId, email: principals.email })
    .from(memberships).innerJoin(principals, eq(principals.id, memberships.principalId))
    .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'marketing')))
  if (!mkt) return []
  // The requester stands for the merge. Never the reviewer: nobody can decide their own request.
  const [eng] = await tx.select({ id: principals.id }).from(principals)
    .where(and(eq(principals.orgId, orgId), eq(principals.kind, 'human'), ne(principals.id, mkt.principalId)))
  if (!eng) return []
  const [row] = await tx.insert(approvalRequests).values({
    orgId, kind: 'launch-review', requestedBy: eng.id, assigneeId: mkt.principalId,
    payload: { pr_url: prUrl, issue_title: title },
  }).returning()
  await recordNotification(tx, { orgId, recipientId: mkt.principalId, kind: 'launch-review', refId: row!.id })
  return mkt.email
    ? [{ to: mkt.email, subject: 'Review launch drafts', text: `A customer-facing change was merged.\n\nPull request: ${prUrl}\n\nOpen your inbox: /me/inbox` }]
    : []
}
