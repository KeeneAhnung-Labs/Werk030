// Routine scheduler: a due routine creates one task for its agent and queues its run (FBR-41, FBR-42, FNFR-22)
import { and, eq, isNotNull, isNull, lte, ne, or } from 'drizzle-orm'
import type { Db } from '../server/db/index'
import { routines, tasks, activity, agents, type Routine } from '../server/db/schema'
import { ensureAgentPrincipal } from '../server/utils/member'
import { queueRun } from '../server/utils/run-queue'
import { nextRun } from '../shared/cron'


// Webhook routines have no timer. A routine without an agent has nobody to create a task for.
const isDue = (now: Date) => and(
  eq(routines.enabled, true),
  ne(routines.kind, 'webhook'),
  isNotNull(routines.agentId),
  or(isNull(routines.nextFireAt), lte(routines.nextFireAt, now)),
)

export async function fireRoutines(db: Db): Promise<void> {
  const now = new Date()
  for (const routine of await db.select().from(routines).where(isDue(now))) {
    // One bad routine must not stop the rest
    try {
      await fire(db, routine, now)
    } catch (err) {
      console.error(`[routines] ${routine.id} not fired:`, err)
    }
  }
}

async function fire(db: Db, routine: Routine, now: Date): Promise<void> {
  const next = nextRun(routine.cronExpr, now)
  if (!next) throw new Error(`not a cron expression: ${routine.cronExpr}`)

  await db.transaction(async (tx) => {
    // Claim the tick first: a second worker waits on the row, then matches nothing (FNFR-22)
    const [claimed] = await tx.update(routines).set({ nextFireAt: next })
      .where(and(eq(routines.id, routine.id), isDue(now))).returning({ id: routines.id })
    if (!claimed || !routine.nextFireAt) return // lost the race, or a new routine that is only scheduled now

    const [agent] = await tx.select().from(agents).where(eq(agents.id, routine.agentId!))
    if (!agent || agent.pausedAt) return // FBR-44: a paused agent gets no new work

    await ensureAgentPrincipal(tx, agent)
    const [task] = await tx.insert(tasks).values({
      orgId: routine.orgId, assigneeId: agent.id, handoff: { description: routine.name, ...(routine.taskTemplate as object), routine: routine.kind },
    }).returning({ id: tasks.id })
    await queueRun(tx, routine.orgId, task!.id, agent, null)
    await tx.insert(activity).values({
      orgId: routine.orgId, actorId: agent.id,
      action: 'routine.fired', targetType: 'routine', targetId: routine.id,
      detail: { routine_name: routine.name, taskId: task!.id },
    })
    await tx.update(routines).set({ lastFiredAt: now }).where(eq(routines.id, routine.id))
  })
}
