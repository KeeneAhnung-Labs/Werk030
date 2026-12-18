// A finished business card waits for its approver before it counts as done (FBR-22, FRN-02).
import { and, arrayContains, desc, eq, inArray, sql } from 'drizzle-orm'
import { approvalRequests, cards, tasks, type RepoLink } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { approvalLink } from './approval-link'
import { approverFor, requesterFor } from './approver'
import { isDelivered, readDelivery } from './delivery'
import { recordNotification, type Note } from './email'
import type { GitHubItem } from './mirror'
import { openProposedTask } from './start-card'

async function askFor(tx: Db, link: RepoLink, card: typeof cards.$inferSelect, payload: { pr_url: string; head_sha?: string }): Promise<Note[]> {
  const [open] = await tx.select({ id: tasks.id, assigneeId: tasks.assigneeId }).from(tasks)
    .where(eq(tasks.cardId, card.id)).orderBy(desc(tasks.createdAt)).limit(1)
  const [last] = await tx.select().from(approvalRequests).where(and(
    eq(approvalRequests.orgId, link.orgId), eq(approvalRequests.kind, 'business-acceptance'), sql`${approvalRequests.payload}->>'pr_url' = ${payload.pr_url}`,
    sql`${approvalRequests.payload}->>'issue_number' = ${String(card.githubNumber)}`,
  )).orderBy(desc(approvalRequests.createdAt)).limit(1)
  const full = { ...payload, issue_number: card.githubNumber, issue_title: card.title, issue_url: card.url }
  if (last?.status === 'pending') {
    await tx.update(approvalRequests).set({ payload: full }).where(eq(approvalRequests.id, last.id))
    return []
  }
  // Accepted stays accepted. Sent back asks again only when the pull request has new commits.
  const before = (last?.payload as { head_sha?: string } | undefined)?.head_sha
  if (last && (last.status === 'accepted' || !payload.head_sha || before === payload.head_sha)) return []

  const taskId = open?.id ?? await openProposedTask(tx, link.orgId, card.id)
  const [spec] = await tx.select({ by: approvalRequests.requestedBy, approver: approvalRequests.assigneeId }).from(approvalRequests)
    .where(and(eq(approvalRequests.taskId, taskId), eq(approvalRequests.kind, 'spec-approval'))).orderBy(desc(approvalRequests.createdAt)).limit(1)
  const to = await approverFor(tx, link.orgId, spec?.approver)
  const by = to && await requesterFor(tx, link.orgId, to.id, [open?.assigneeId, spec?.by])
  if (!to || !by) return []
  const [row] = await tx.insert(approvalRequests)
    .values({ orgId: link.orgId, kind: 'business-acceptance', taskId, requestedBy: by, assigneeId: to.id, payload: full }).returning({ id: approvalRequests.id })
  await recordNotification(tx, { orgId: link.orgId, recipientId: to.id, kind: 'business-acceptance', refId: row!.id })
  await logActivity(tx, { orgId: link.orgId, actorId: by, action: 'approval_requested', targetType: 'approval_request', targetId: row!.id, detail: { kind: 'business-acceptance' } })
  return to.email ? [{ to: to.email, subject: 'Needs your decision: Accept delivery', text: `${card.title} is ready for you to check.\n\nDecide here: ${await approvalLink(tx, row!.id)}` }] : []
}

/** Asks the approver of every card this pull request delivers that is labelled `needs:acceptance`. */
export async function requestAcceptance(tx: Db, link: RepoLink, pr: GitHubItem): Promise<Note[]> {
  // From a branch of the repository itself: a stranger's fork must not reach the approver's inbox
  if (pr.state !== 'open' || pr.head?.repo?.full_name?.toLowerCase() !== link.repo.toLowerCase()) return []
  const { issues, criteria, screenshots, previewUrl } = readDelivery(pr.body ?? '', link.repo)
  if (!issues.length || !isDelivered(pr.draft ?? false, criteria)) return []
  const waiting = await tx.select().from(cards).where(and(
    eq(cards.repoLinkId, link.id), eq(cards.kind, 'issue'), inArray(cards.githubNumber, issues), arrayContains(cards.labels, ['needs:acceptance']),
  )).for('update') // two deliveries of the same news must not ask twice
  const notes: Note[] = []
  for (const card of waiting) {
    notes.push(...await askFor(tx, link, card, {
      pr_url: pr.html_url, head_sha: pr.head.sha, ...{ pr_number: pr.number, criteria, screenshots, preview_url: previewUrl },
    }))
  }
  return notes
}
