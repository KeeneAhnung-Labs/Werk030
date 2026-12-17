// The address in a mail: the page of the decision itself, so deciding from a phone takes at most three taps (FNFR-83).
import { eq } from 'drizzle-orm'
import { approvalRequests, orgs } from '../db/schema'
import type { Db } from '../db'
import { approvalPath } from '../../shared/approval-path'
import { consoleUrl } from './email'

export async function approvalLink(db: Pick<Db, 'select'>, id: string): Promise<string> {
  const [row] = await db.select({ id: approvalRequests.id, kind: approvalRequests.kind, taskId: approvalRequests.taskId, slug: orgs.slug })
    .from(approvalRequests).innerJoin(orgs, eq(orgs.id, approvalRequests.orgId)).where(eq(approvalRequests.id, id))
  return consoleUrl(row ? approvalPath(row.slug, row) : '/me/inbox')
}
