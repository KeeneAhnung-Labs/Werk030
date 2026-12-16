import { eq, and } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { approvalRequests, activity, tasks, cards, repoLinks } from '../../../../db/schema'
import { canDecide } from '../../../../utils/access'
import { findMember } from '../../../../utils/member'
import { getInstallationToken } from '../../../../utils/github-token'

const body = z.object({
  decision: z.enum(['approved', 'rejected', 'accepted', 'sent-back']),
  reason: z.string().optional(),
})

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
    const actor = { id: member.principalId }
    if (req.status !== 'pending') throw createError({ status: 409, message: 'already decided' })
    if (req.requestedBy === actor.id) throw createError({ status: 403, message: 'cannot approve your own request' })
    await db.update(approvalRequests).set({
      status: decision as 'approved',
      decisionReason: reason ?? null,
      decidedAt: new Date(),
    }).where(eq(approvalRequests.id, req.id))
    await db.insert(activity).values({
      orgId: req.orgId, actorId: actor.id,
      action: `approval_${decision}`, targetType: 'approval_request', targetId: req.id,
      detail: { kind: req.kind, reason: reason ?? null },
    })
    if (decision === 'approved' && req.kind === 'spec-approval' && req.taskId) {
      const [t] = await db.select({ cardId: tasks.cardId }).from(tasks).where(and(eq(tasks.id, req.taskId), eq(tasks.orgId, req.orgId)))
      if (t?.cardId) {
        const [c] = await db.select({ repoLinkId: cards.repoLinkId, githubNumber: cards.githubNumber })
          .from(cards).where(eq(cards.id, t.cardId))
        if (c) {
          const [rl] = await db.select({ githubInstallationId: repoLinks.githubInstallationId, repo: repoLinks.repo })
            .from(repoLinks).where(eq(repoLinks.id, c.repoLinkId))
          if (rl?.githubInstallationId) {
            try {
              const token = await getInstallationToken(Number(rl.githubInstallationId))
              await fetch(`https://api.github.com/repos/${rl.repo}/issues/${c.githubNumber}/labels`, {
                method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ labels: ['ready'] }),
              })
            } catch (e) { console.error('[decide] github label error', e) }
          }
        }
      }
    }
    if (decision === 'accepted' && req.kind === 'business-acceptance' && req.taskId) {
      await db.update(tasks).set({ status: 'done', updatedAt: new Date() }).where(and(eq(tasks.id, req.taskId), eq(tasks.orgId, req.orgId)))
    }
    return { ok: true, decision }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
