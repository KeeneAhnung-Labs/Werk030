import { Cron } from 'croner'

/** The first time after `from` that the schedule matches, read as UTC. Null if it is not a schedule. */
export function nextRun(expr: string | null | undefined, from = new Date()): Date | null {
  if (!expr) return null
  try {
    return new Cron(expr, { timezone: 'UTC' }).nextRun(from)
  } catch {
    return null
  }
}
