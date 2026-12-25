// A merged customer-facing PR: the launch agent drafts the texts, marketing reviews them (FBR-30). Nothing here publishes (FBR-31).
import { and, desc, eq, sql } from 'drizzle-orm'
import { OUTSIDE_REQUEST_MAIL } from '../../shared/outside-request'
import { approvalRequests, type Run } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { approvalLink } from './approval-link'
import { launchReviewer, requesterFor, type Decider } from './approver'
import { recordNotification, type Note } from './email'
import { readLaunchAnswer, type LaunchDrafts } from './launch-drafts'
import { startLaunch } from './start-card'

interface Payload { pr_url: string; issue_title: string; drafts?: LaunchDrafts; text?: string; outside_request?: string }

async function ask(tx: Db, orgId: string, to: Decider, by: string, taskId: string | null, payload: Payload, runId?: string): Promise<string> {
  const [row] = await tx.insert(approvalRequests)
    .values({ orgId, kind: 'launch-review', requestedBy: by, assigneeId: to.id, taskId, runId, payload }).returning({ id: approvalRequests.id })
  await recordNotification(tx, { orgId, recipientId: to.id, kind: 'launch-review', refId: row!.id })
  await logActivity(tx, { orgId, actorId: by, action: 'approval_requested', targetType: 'approval_request', targetId: row!.id, detail: { kind: 'launch-review' } })
  return row!.id
}

const note = async (tx: Db, to: Decider, what: string, prUrl: string, id: string): Promise<Note[]> =>
  to.email ? [{ to: to.email, subject: 'Review launch drafts', text: `${what}\n\nPull request: ${prUrl}\n\nDecide here: ${await approvalLink(tx, id)}` }] : []

/**
 * One launch review per PR and org, however often GitHub reports the merge (FNFR-22). It waits in the inbox at once, so a
 * launch is not lost when the agent fails; the email comes with the drafts. Returns who to email now.
 */
export async function requestLaunchReview(
  tx: Db, orgId: string, pr: { cardId: string; url: string; title: string; mergedAt: string },
): Promise<Note[]> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`launch-review:${orgId}:${pr.url}`}))`)
  const [existing] = await tx.select({ id: approvalRequests.id }).from(approvalRequests).where(and(
    eq(approvalRequests.orgId, orgId), eq(approvalRequests.kind, 'launch-review'), sql`${approvalRequests.payload}->>'pr_url' = ${pr.url}`,
  )).limit(1)
  const to = existing ? null : await launchReviewer(tx, orgId)
  if (!to) return []
  const launch = await startLaunch(tx, orgId, pr.cardId, `Merged on ${pr.mergedAt.slice(0, 10)}.`)
  const by = await requesterFor(tx, orgId, to.id, [launch?.agentId])
  if (!by) return []
  const id = await ask(tx, orgId, to, by, launch?.taskId ?? null, { pr_url: pr.url, issue_title: pr.title })
  return launch ? [] : note(tx, to, 'A customer-facing change was merged. No launch agent is hired, so there are no drafts.', pr.url, id)
}

/** Puts something on the task's review: the waiting one, or a new one after the last was sent back. Returns who to email. */
async function update(db: Db, run: Run, news: Pick<Payload, 'drafts' | 'text' | 'outside_request'>, what: string): Promise<Note[]> {
  return db.transaction(async (tx) => {
    const [last] = await tx.select().from(approvalRequests).where(and(
      eq(approvalRequests.orgId, run.orgId), eq(approvalRequests.taskId, run.taskId), eq(approvalRequests.kind, 'launch-review'),
    )).orderBy(desc(approvalRequests.createdAt)).limit(1).for('update')
    if (!last || ['approved', 'rejected'].includes(last.status)) return []
    const { pr_url, issue_title } = last.payload as Payload
    const payload = { pr_url, issue_title, ...news }
    const to = await launchReviewer(tx, run.orgId, last.assigneeId)
    if (!to) return []
    let id = last.id
    if (last.status === 'pending') await tx.update(approvalRequests).set({ payload, runId: run.id }).where(eq(approvalRequests.id, last.id))
    else id = await ask(tx, run.orgId, to, run.agentId, run.taskId, payload, run.id)
    return note(tx, to, news.outside_request ? `${what}\n\n${OUTSIDE_REQUEST_MAIL}` : what, pr_url, id)
  })
}

/** Returns the words for the task and who to email. Throws when the answer is not drafts. */
export async function saveDrafts(db: Db, run: Run, raw: string): Promise<{ text: string; notes: Note[] }> {
  const { drafts, needs_info: missing, outside_request } = readLaunchAnswer(raw)
  if (!drafts) {
    const text = `The launch agent needs to know: ${missing}\nWrite the answer and send it back.`
    return { text, notes: await update(db, run, { text, outside_request }, text) }
  }
  const text = [drafts.release_note, drafts.changelog, drafts.social_post, drafts.customer_message].join('\n\n')
  return { text, notes: await update(db, run, { drafts, outside_request }, 'The launch drafts are ready.') }
}

export async function saveFailure(db: Db, run: Run, why: string): Promise<Note[]> {
  const text = `The launch agent could not write the drafts: ${why}\nSend it back to try again.`
  return update(db, run, { text }, text)
}
