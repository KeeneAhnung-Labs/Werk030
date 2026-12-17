import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { approvalRequests } from '../../../../db/schema'
import { canDecide } from '../../../../utils/access'
import { MAX_TEXT } from '../../../../utils/agent-message-rules'
import { answerAsk } from '../../../../utils/answer-ask'
import { findMember } from '../../../../utils/member'
import { decideApproval } from '../../../../utils/decide-approval'
import { proposedCard } from '../../../../utils/proposed-card'
import { wakeWorkers } from '../../../../utils/run-queue'

const body = z.object({
  decision: z.enum(['approved', 'rejected', 'accepted', 'sent-back', 'answered']),
  reason: z.string().trim().max(MAX_TEXT).optional(), // for 'answered': the answer
  card: proposedCard.optional(), // the proposed card as the approver changed it
}).refine((b) => !b.card || b.decision === 'approved', 'a changed card can only be approved')

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ status: 400, message: parsed.error.message })
  const { decision, reason } = parsed.data
  if (['rejected', 'sent-back', 'answered'].includes(decision) && !reason) {
    throw createError({ status: 400, message: 'Write the reason or the answer' })
  }
  try {
    const db = useDb()
    const [req] = await db.select().from(approvalRequests)
      .where(eq(approvalRequests.id, event.context.params!.id as string))
    if (!req) throw createError({ statusCode: 404 })
    const member = await findMember(db, session.zitadelId, { id: req.orgId })
    if (!member || req.assigneeId !== member.principalId) throw createError({ statusCode: 404 })
    if (!canDecide(member.role, req.kind)) throw createError({ statusCode: 403, message: `Your role here (${member.role}) can't decide this.` })
    if (req.status !== 'pending') throw createError({ status: 409, message: 'already decided' })
    if (req.requestedBy === member.principalId) throw createError({ status: 403, message: 'cannot approve your own request' })
    if (decision === 'answered') {
      if (req.kind !== 'agent-ask') throw createError({ statusCode: 422, message: 'Only a question can be answered' })
      const { resumed } = await answerAsk(db, req, { id: member.principalId, role: member.role }, reason!)
      if (resumed) await wakeWorkers(req.taskId!)
      return { ok: true, decision, resumed }
    }
    await decideApproval(db, req, member.principalId, { ...parsed.data, decision })
    if (req.kind === 'launch-review' && decision === 'sent-back') await wakeWorkers(req.taskId!)
    return { ok: true, decision }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
