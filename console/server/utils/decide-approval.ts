// One decision on one approval (FBR-13, FBR-22). GitHub and the console change together: if GitHub refuses, nothing is decided.
import { and, eq } from 'drizzle-orm'
import { createError } from 'h3'
import { approvalRequests, cards, repoLinks, tasks, type ApprovalRequest } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { issueWriter } from './github-issues'
import { GITHUB, type GitHubIo } from './github-token'
import { mirrorItem } from './mirror'
import { cardIssue, type ProposedCard } from './proposed-card'
import { finishTask, reopenTask, resumeWithAnswer } from './start-card'

export interface Decision { decision: 'approved' | 'rejected' | 'accepted' | 'sent-back'; reason?: string; card?: ProposedCard }

/** The request a proposed card belongs to; missing on approvals that were not made by the spec agent. */
const requestOf = (req: ApprovalRequest) => (req.payload as { request?: { number: number } }).request

const githubRefused = (err: unknown) => {
  console.error('[decide]', err)
  return createError({ statusCode: 502, message: 'GitHub did not take the change, so nothing was decided. Try again.' })
}

/** Written on the pull request, where the person who merges sees it. Sent back: the reason stays with the task for the next run. */
async function settleDelivery(tx: Db, req: ApprovalRequest, { decision, reason }: Decision, io: GitHubIo): Promise<void> {
  if (decision === 'accepted') await finishTask(tx, req.orgId, req.taskId!)
  else await reopenTask(tx, req.orgId, req.taskId!, { question: 'Does the delivery do what was asked?', answer: `No, sent back: ${reason}` })
  const { pr_number: pr, head_sha: head } = req.payload as { pr_number?: number; head_sha?: string }
  const [row] = await tx.select({ link: repoLinks }).from(tasks).innerJoin(cards, eq(cards.id, tasks.cardId)).innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
    .where(and(eq(tasks.id, req.taskId!), eq(tasks.orgId, req.orgId)))
  if (!row || !pr) return
  const at = head ? ` at ${head.slice(0, 7)}` : ''
  try {
    const issues = await issueWriter(row.link, io, 'pull_requests')
    await issues.comment(pr, decision === 'accepted' ? `[approver] [accepted]${at}` : `[approver] [sent back]${at}\n${reason}`)
  } catch (err) { throw githubRefused(err) }
}

/** Sent back: the launch agent writes the drafts again, with the reason. Approved or rejected: the task is done. */
async function settleLaunch(tx: Db, req: ApprovalRequest, actorId: string, { decision, reason }: Decision): Promise<void> {
  if (decision !== 'sent-back') {
    if (req.taskId) await finishTask(tx, req.orgId, req.taskId)
    return
  }
  const again = !!req.taskId && await resumeWithAnswer(tx, {
    orgId: req.orgId, taskId: req.taskId, agentId: req.requestedBy, actorId, question: 'Are the launch drafts good?', answer: `No, write them again: ${reason}`,
  })
  if (!again) throw createError({ statusCode: 409, message: 'No launch agent can take this back now: none is hired, or it is still writing. Nothing was decided.' })
}

/** Approved: the issue gets the edits and the `ready` label. Rejected: it closes, and the request says why. */
async function settleCard(tx: Db, req: ApprovalRequest, { decision, reason, card: edited }: Decision, io: GitHubIo): Promise<void> {
  const [row] = await tx.select({ number: cards.githubNumber, title: cards.title, link: repoLinks }).from(tasks)
    .innerJoin(cards, eq(cards.id, tasks.cardId)).innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
    .where(and(eq(tasks.id, req.taskId!), eq(tasks.orgId, req.orgId)))
  const request = requestOf(req)
  if (!row || (decision !== 'approved' && !request)) return
  try {
    const issues = await issueWriter(row.link, io)
    if (decision === 'approved') {
      if (edited && request) await mirrorItem(tx, row.link, 'issue', await issues.edit(row.number, cardIssue(edited, request.number)))
      await issues.label(row.number, ['ready'])
    } else {
      await mirrorItem(tx, row.link, 'issue', await issues.edit(row.number, { state: 'closed', state_reason: 'not_planned' }))
      await issues.comment(request!.number, `[approver] [rejected] #${row.number} ${row.title}\n${reason}`)
    }
  } catch (err) { throw githubRefused(err) }
}

/** Closes a waiting request and logs it. The condition makes the second of two clicks lose. */
export async function closeRequest(
  tx: Db, req: ApprovalRequest, actorId: string,
  to: Pick<ApprovalRequest, 'status' | 'decisionReason'> & { payload?: object }, detail: object = {},
): Promise<void> {
  const [won] = await tx.update(approvalRequests).set({ ...to, decidedAt: new Date() })
    .where(and(eq(approvalRequests.id, req.id), eq(approvalRequests.status, 'pending'))).returning({ id: approvalRequests.id })
  if (!won) throw createError({ statusCode: 409, message: 'already decided' })
  await logActivity(tx, {
    orgId: req.orgId, actorId, action: `approval_${to.status}`, targetType: 'approval_request', targetId: req.id,
    detail: { kind: req.kind, reason: to.decisionReason, ...detail },
  })
}

export async function decideApproval(db: Db, req: ApprovalRequest, actorId: string, what: Decision, io: GitHubIo = GITHUB): Promise<void> {
  const { decision, reason, card } = what
  if (req.kind === 'agent-ask') throw createError({ statusCode: 422, message: 'A question needs an answer, not a decision' })
  if (req.kind === 'spec-approval' && requestOf(req) && !['approved', 'rejected'].includes(decision)) {
    throw createError({ statusCode: 422, message: 'Approve the card, change it and approve it, or reject it' })
  }
  if (req.kind === 'launch-review' && !['approved', 'rejected', 'sent-back'].includes(decision)) {
    throw createError({ statusCode: 422, message: 'Approve the drafts, send them back or reject them' })
  }
  if (req.kind === 'business-acceptance' && !['accepted', 'sent-back'].includes(decision)) {
    throw createError({ statusCode: 422, message: 'Accept the delivery or send it back' })
  }
  await db.transaction(async (tx) => {
    await closeRequest(tx, req, actorId, {
      status: decision, decisionReason: reason ?? null, ...(card && { payload: { ...(req.payload as object), cards: [card] } }),
    }, card && { edited: true })
    // Last, so a rollback has nothing on GitHub to take back
    if (req.kind === 'business-acceptance' && req.taskId) await settleDelivery(tx, req, what, io)
    if (req.kind === 'launch-review') await settleLaunch(tx, req, actorId, what)
    if (req.kind === 'spec-approval' && req.taskId) await settleCard(tx, req, what, io)
  })
}
