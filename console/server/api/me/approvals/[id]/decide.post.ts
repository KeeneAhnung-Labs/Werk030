import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { approvalRequests } from '../../../../db/schema'
import { canDecide } from '../../../../utils/access'
import { findMember } from '../../../../utils/member'
import { decideApproval } from '../../../../utils/decide-approval'
import { proposedCard } from '../../../../utils/proposed-card'

const body = z.object({
  decision: z.enum(['approved', 'rejected', 'accepted', 'sent-back']),
  reason: z.string().optional(),
  card: proposedCard.optional(), // the proposed card as the approver changed it
}).refine((b) => !b.card || b.decision === 'approved', 'a changed card can only be approved')

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ status: 400, message: parsed.error.message })
  const { decision, reason } = parsed.data
  if (['rejected', 'sent-back'].includes(decision) && !reason) {
    throw createError({ status: 400, message: 'reason is required for rejected or sent-back' })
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
    await decideApproval(db, req, member.principalId, parsed.data)
    return { ok: true, decision }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
