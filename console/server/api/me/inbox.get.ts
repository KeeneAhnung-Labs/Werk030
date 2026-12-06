import { eq, and, desc } from 'drizzle-orm'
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
    const rows = (await db.select({ approval: approvalRequests, orgSlug: orgs.slug, orgName: orgs.name }).from(approvalRequests)
      .innerJoin(orgs, eq(orgs.id, approvalRequests.orgId))
      .innerJoin(memberships, and(
        eq(memberships.principalId, approvalRequests.assigneeId),
        eq(memberships.orgId, approvalRequests.orgId),
      ))
      .innerJoin(principals, eq(principals.id, memberships.principalId))
      .where(and(eq(principals.zitadelId, session.zitadelId), eq(approvalRequests.status, 'pending')))
      .orderBy(desc(approvalRequests.createdAt)).limit(50)).map((r) => ({ ...r.approval, orgSlug: r.orgSlug, orgName: r.orgName }))
    const enriched = await Promise.all(rows.map(async (r) => {
      let taskTitle: string | null = null
      if (r.taskId) {
        const [t] = await db.select({ cardId: tasks.cardId }).from(tasks).where(eq(tasks.id, r.taskId))
        if (t?.cardId) {
          const [c] = await db.select({ title: cards.title }).from(cards).where(eq(cards.id, t.cardId))
          taskTitle = c?.title ?? null
        }
      }
      return { ...r, taskTitle, kindLabel: KIND_LABELS[r.kind] ?? r.kind }
    }))
    return enriched
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
