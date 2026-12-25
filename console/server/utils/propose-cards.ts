// The spec agent's answer becomes issues under the request, each waiting for a person (FBR-12, FBR-13, FBR-15).
import { and, eq } from 'drizzle-orm'
import { OUTSIDE_REQUEST_MAIL } from '../../shared/outside-request'
import { approvalRequests, repoLinks, type Run, type Task } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { approvalLink } from './approval-link'
import { approverFor, ownerOf, type Decider } from './approver'
import { consoleUrl, recordNotification, sendEmail } from './email'
import { issueWriter } from './github-issues'
import { GITHUB, type GitHubIo } from './github-token'
import { mirrorItem } from './mirror'
import { cardIssue, proposal, type ProposedCard } from './proposed-card'
import { openProposedTask } from './start-card'

export interface Request { number: number; title: string; url: string; labels: string[]; repo: string }

type Writer = Awaited<ReturnType<typeof issueWriter>>

async function ask(db: Db, run: Run, to: Decider, kind: 'spec-approval' | 'agent-ask', taskId: string, payload: object): Promise<string> {
  const [row] = await db.insert(approvalRequests)
    .values({ orgId: run.orgId, kind, taskId, runId: run.id, requestedBy: run.agentId, assigneeId: to.id, payload }).returning({ id: approvalRequests.id })
  await recordNotification(db, { orgId: run.orgId, recipientId: to.id, kind, refId: row!.id })
  await logActivity(db, { orgId: run.orgId, actorId: run.agentId, action: 'approval_requested', targetType: 'approval_request', targetId: row!.id, detail: { kind } })
  return row!.id
}

/** One card: the issue, the link to its request, then the approval. Returns "#12", with a note when the link failed. */
async function fileCard(db: Db, run: Run, link: typeof repoLinks.$inferSelect, request: Request, writer: Writer, card: ProposedCard, to: Decider, warning?: string): Promise<string> {
  const labels = ['dept:dev', 'lane:spec', ...(request.labels.includes('dept:business') ? ['needs:acceptance'] : [])]
  const issue = await writer.create({ ...cardIssue(card, request.number), labels })
  await db.transaction(async (tx) => {
    const cardId = await mirrorItem(tx, link, 'issue', issue)
    const taskId = await openProposedTask(tx, run.orgId, cardId)
    await ask(tx, run, to, 'spec-approval', taskId, { cards: [card], issue_url: issue.html_url, request: { number: request.number, title: request.title, url: request.url }, outside_request: warning })
  })
  // The text names the request too, so a card without the link is still found
  const linked = await writer.addSubIssue(request.number, issue.id).then(() => true, (err) => { console.error('[spec] sub-issue link', err); return false })
  return linked ? `#${issue.number}` : `#${issue.number} (not linked as a sub-issue)`
}

/** Returns what happened, in words for the run. `question` is set when the request needs a person before there are cards. */
export async function proposeCards(
  db: Db, run: Run, task: Task, request: Request, answer: string, io: GitHubIo = GITHUB,
): Promise<{ summary: string; question?: string }> {
  let json: unknown
  try { json = JSON.parse(answer) } catch { /* refused below */ }
  const parsed = proposal.safeParse(json)
  if (!parsed.success) throw new Error('the spec agent\'s answer is not in the card format')
  const { cards, needs_info: missing, pending_decision: decision, outside_request: warning } = parsed.data

  // A worker that died while filing: the next attempt must not file the same request twice
  const filed = await db.select({ id: approvalRequests.id }).from(approvalRequests).where(eq(approvalRequests.runId, run.id))
  if (filed.length) return { summary: `an earlier attempt filed ${filed.length} of its cards and stopped; check the request` }

  const [link] = await db.select().from(repoLinks).where(and(eq(repoLinks.orgId, run.orgId), eq(repoLinks.repo, request.repo)))
  if (!link) throw new Error('the repository is no longer linked')
  const named = (task.handoff as { approverId?: string } | null)?.approverId
  const to = decision ? await ownerOf(db, run.orgId) : await approverFor(db, run.orgId, named)
  if (!to) throw new Error('nobody in this org can approve cards: add an approver or an owner')
  const writer = await issueWriter(link, io)

  const question = decision || missing
  let page = consoleUrl('/me/inbox')
  if (question) {
    await writer.comment(request.number, `[spec-agent] [${decision ? 'pending decision' : 'needs info'}]\n${question}`)
    const id = await db.transaction((tx) => ask(tx, run, to, 'agent-ask', task.id, { from: 'Spec agent', text: question, issue_title: request.title, issue_url: request.url, outside_request: warning }))
    page = await approvalLink(db, id)
  }
  const numbers: string[] = []
  for (const card of cards) numbers.push(await fileCard(db, run, link, request, writer, card, to, warning))

  if (to.email) {
    const what = question ? 'The spec agent has a question about a request.' : `${cards.length} proposed card(s) wait for your decision.`
    sendEmail(to.email, `Needs your decision: ${question ? 'Agent question' : 'Approve cards'}`, [what, warning && OUTSIDE_REQUEST_MAIL, `Decide here: ${page}`].filter(Boolean).join('\n\n'))
      .catch((e) => console.error('[spec] email error', e))
  }
  return question ? { summary: 'the request needs an answer first', question } : { summary: `proposed ${numbers.join(', ')}` }
}
