import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, approvalRequests, notifications, principals, activity, memberships, tasks, runs } from '../../../../db/schema'
import { sendEmail } from '../../../../utils/email'

const body = z.object({
  kind: z.enum(['spec-approval', 'business-acceptance', 'launch-review', 'merge-human-gate']),
  taskId: z.string().uuid().optional(),
  runId: z.string().uuid().optional(),
  assigneeId: z.string().uuid(),
  payload: z.record(z.unknown()).default({}),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ status: 400, message: parsed.error.message })
  const data = parsed.data
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const requester = { id: session.principalId }
    const [assignee] = await db.select({ email: principals.email }).from(memberships)
      .innerJoin(principals, eq(principals.id, memberships.principalId))
      .where(and(eq(memberships.principalId, data.assigneeId), eq(memberships.orgId, org.id)))
    if (!assignee) throw createError({ statusCode: 422, message: 'Assignee is not a member of this org' })
    if (data.taskId) {
      const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, data.taskId), eq(tasks.orgId, org.id)))
      if (!t) throw createError({ statusCode: 422, message: 'Task not found in this org' })
    }
    if (data.runId) {
      const [r] = await db.select({ id: runs.id }).from(runs).where(and(eq(runs.id, data.runId), eq(runs.orgId, org.id)))
      if (!r) throw createError({ statusCode: 422, message: 'Run not found in this org' })
    }
    const [row] = await db.insert(approvalRequests).values({
      orgId: org.id,
      kind: data.kind,
      taskId: data.taskId ?? null,
      runId: data.runId ?? null,
      requestedBy: requester.id,
      assigneeId: data.assigneeId,
      payload: data.payload,
    }).returning()
    if (!row) throw createError({ status: 500, message: 'Insert failed' })
    // Insert notification row (deduplication handled downstream)
    await db.insert(notifications).values({
      orgId: org.id,
      recipientId: data.assigneeId,
      kind: data.kind,
      refId: row.id,
    })
    // Activity log
    await db.insert(activity).values({
      orgId: org.id, actorId: requester.id,
      action: 'approval_requested', targetType: 'approval_request', targetId: row.id,
      detail: { kind: data.kind },
    })
    // Send email async — does not block response
    if (assignee.email) {
      const labels: Record<string, string> = {
        'spec-approval': 'Aprobar especificación',
        'business-acceptance': 'Aceptar entrega',
        'launch-review': 'Revisar publicación',
        'merge-human-gate': 'Aprobar fusión',
      }
      sendEmail(assignee.email, `Necesita tu decisión: ${labels[data.kind]}`, `Tienes una nueva solicitud pendiente en la fábrica SoulTech.\n\nTipo: ${labels[data.kind]}\n\nEntra a tu bandeja: /me/inbox`)
        .catch((e) => console.error('[approval] email error', e))
    }
    return row
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
