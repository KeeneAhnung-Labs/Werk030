import { eq, and, sql } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../../db'
import { tasks, agents, orgs } from '../../../../../db/schema'
import { logActivity } from '../../../../../utils/activity'
import { ensureAgentPrincipal, isMember } from '../../../../../utils/member'
import { queueRun, stopOtherRuns, wakeWorkers } from '../../../../../utils/run-queue'

const body = z.object({ assigneeId: z.string().uuid() })

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const data = await readBody(event)
  const parsed = body.safeParse(data)
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })

    // The assignee is one of this org's roster agents or any of its members (FNFR-95)
    const [agent] = await db.select().from(agents)
      .where(and(eq(agents.id, parsed.data.assigneeId), eq(agents.orgId, org.id)))
    if (agent?.pausedAt) throw createError({ status: 409, message: 'This agent is paused' })
    if (!agent && !(await isMember(db, org.id, parsed.data.assigneeId))) throw createError({ status: 422, message: 'Assignee is not a member of this org' })

    const taskId = event.context.params!.id as string
    const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, org.id)))
    if (!task) throw createError({ status: 404 })

    // If assignee is an agent and task is not running, queue a run
    const starts = !!agent && task.status !== 'running'
    // One transaction: a run that may not be queued leaves the task as it was
    await db.transaction(async (tx) => {
      if (agent) await ensureAgentPrincipal(tx, agent)
      await tx.update(tasks)
        .set({ assigneeId: parsed.data.assigneeId, updatedAt: sql`now()` })
        .where(eq(tasks.id, taskId))
      await logActivity(tx, {
        orgId: org.id, actorId: session.principalId,
        action: 'task.assigned', targetType: 'task', targetId: taskId,
        detail: { assigneeId: parsed.data.assigneeId, previousAssigneeId: task.assigneeId },
      })
      await stopOtherRuns(tx, taskId, parsed.data.assigneeId)
      if (agent && starts) await queueRun(tx, org.id, taskId, agent, session.principalId)
    })
    if (starts) await wakeWorkers(taskId)

    return { assigned: true }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
