// Routine scheduler: fire due routines idempotently (FBR-41, FBR-42, FNFR-22)
import { eq, lte, or, isNull, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { routines, tasks, activity } from '../server/db/schema'

// shortcut: cron parsing limited to friday-summary pattern; upgrade to croner when needed
function nextFridaySummaryFire(): Date {
  const now = new Date()
  const d = new Date(now)
  // ISO day 5 = Friday; getDay() 5 = Friday
  const daysUntilFriday = (5 - d.getDay() + 7) % 7 || 7
  d.setDate(d.getDate() + daysUntilFriday)
  d.setHours(7, 0, 0, 0)
  return d
}

function nextFireAt(kind: string): Date | null {
  if (kind === 'friday-summary') return nextFridaySummaryFire()
  return null
}

export async function fireRoutines(db: NodePgDatabase<Record<string, unknown>>): Promise<void> {
  const now = new Date()
  const due = await db.select().from(routines).where(
    // enabled AND (next_fire_at IS NULL OR next_fire_at <= now)
    sql`enabled = true AND (next_fire_at IS NULL OR next_fire_at <= ${now.toISOString()})`,
  )

  for (const r of due) {
    // Idempotency: window key prevents duplicate tasks from double-delivery (FNFR-22)
    const windowMs = (r.idempotencyWindowSeconds ?? 300) * 1000
    const windowKey = `${r.id}:${Math.floor(now.getTime() / windowMs)}`
    const [already] = await db.select({ id: activity.id }).from(activity).where(
      sql`action = 'routine.fired' AND detail->>'idempotency_key' = ${windowKey}`,
    )
    if (already) continue

    // Create a task for this routine (no card — cardId is nullable since W5 migration)
    const template = (r.taskTemplate as Record<string, unknown>) ?? {}
    if (r.agentId) {
      await db.insert(tasks).values({
        orgId: r.orgId,
        cardId: null,
        assigneeId: r.agentId,
        status: 'pending',
        handoff: template,
      })
    }

    // Mark fired
    await db.insert(activity).values({
      orgId: r.orgId,
      actorId: r.agentId ?? r.orgId,  // agent or org as actor
      action: 'routine.fired',
      targetType: 'routine',
      targetId: r.id,
      detail: { idempotency_key: windowKey, routine_name: r.name },
    })

    // Advance next_fire_at
    const next = nextFireAt(r.kind)
    await db.update(routines).set({
      lastFiredAt: now,
      nextFireAt: next,
    }).where(eq(routines.id, r.id))
  }
}
