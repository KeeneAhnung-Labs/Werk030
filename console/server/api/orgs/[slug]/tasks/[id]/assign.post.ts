import { eq, and, sql } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../../db'
import { tasks, agents, memberships, orgs, runs, activity } from '../../../../../db/schema'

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

    // Verify assignee is a member of this org (FNFR-95)
    const [membership] = await db.select().from(memberships)
      .where(and(eq(memberships.principalId, parsed.data.assigneeId), eq(memberships.orgId, org.id)))
    if (!membership) throw createError({ status: 422, message: 'Assignee is not a member of this org' })

    const taskId = event.context.params!.id as string
    const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, org.id)))
    if (!task) throw createError({ status: 404 })

    await db.update(tasks)
      .set({ assigneeId: parsed.data.assigneeId, updatedAt: sql`now()` })
      .where(eq(tasks.id, taskId))

    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'task.assigned', targetType: 'task', targetId: taskId,
      detail: { assigneeId: parsed.data.assigneeId, previousAssigneeId: task.assigneeId },
    })

    // If assignee is an agent and task is not running, queue a run
    const [agent] = await db.select().from(agents)
      .where(and(eq(agents.id, parsed.data.assigneeId), eq(agents.orgId, org.id)))
    if (agent && !agent.pausedAt && task.status !== 'running') {
      await db.insert(runs).values({
        orgId: org.id,
        taskId,
        agentId: agent.id,
        model: agent.model,
        status: 'queued',
      })
      // Nudge workers via NATS if available (fire-and-forget)
      try {
        const { connect } = await import('@nats-io/transport-node')
        const nc = await connect({ servers: process.env.NATS_URL ?? 'nats://localhost:4222', timeout: 2000 })
        await nc.publish('factory.wake', new TextEncoder().encode(taskId))
        await nc.drain()
      } catch { /* workers will catch it on the 30 s poll */ }
    }

    return { assigned: true }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
