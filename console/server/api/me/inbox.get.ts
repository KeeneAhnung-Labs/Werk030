import { eq, and, desc, getTableColumns } from 'drizzle-orm'
import { useDb } from '../../db'
import { approvalRequests, principals, memberships, orgs, tasks, cards } from '../../db/schema'

const KIND_LABELS: Record<string, string> = {
  'spec-approval': 'Approve spec',
  'business-acceptance': 'Accept delivery',
  'launch-review': 'Review launch drafts',
  'merge-human-gate': 'Approve merge',
  'agent-ask': 'Agent question',
}

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    // Only approvals assigned to me in orgs I still belong to
    const rows = await db.select({ ...getTableColumns(approvalRequests), orgSlug: orgs.slug, orgName: orgs.name, taskTitle: cards.title }).from(approvalRequests)
      .innerJoin(orgs, eq(orgs.id, approvalRequests.orgId))
      .innerJoin(memberships, and(
        eq(memberships.principalId, approvalRequests.assigneeId),
        eq(memberships.orgId, approvalRequests.orgId),
      ))
      .innerJoin(principals, eq(principals.id, memberships.principalId))
      .leftJoin(tasks, eq(tasks.id, approvalRequests.taskId)).leftJoin(cards, eq(cards.id, tasks.cardId))
      .where(and(eq(principals.zitadelId, session.zitadelId), eq(approvalRequests.status, 'pending')))
      .orderBy(desc(approvalRequests.createdAt)).limit(50)
    return rows.map((r) => ({ ...r, kindLabel: KIND_LABELS[r.kind] ?? r.kind }))
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
