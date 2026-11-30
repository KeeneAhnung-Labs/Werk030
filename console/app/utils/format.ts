/** Shown where a value does not exist yet. */
export const NONE = 'n/a'

/** The API answers 200 with `{ _degraded: true }` when it failed: treat that as a failure, never as data. */
export const isDegraded = (value: unknown) => !!value && typeof value === 'object' && '_degraded' in value

export function errorMessage(error: unknown): string {
  return (error as { data?: { message?: string } } | null)?.data?.message ?? 'Please try again.'
}

/** "3h ago" for the past, "in 3h" for the future. */
export function timeAgo(ts: unknown, now = Date.now()): string {
  if (!ts) return NONE
  const diff = now - new Date(ts as string).getTime()
  const m = Math.floor(Math.abs(diff) / 60_000)
  const span = m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
  return diff < 0 ? `in ${span}` : `${span} ago`
}

export const APPROVAL_KINDS: Record<string, string> = {
  'spec-approval': 'Spec approval',
  'business-acceptance': 'Business acceptance',
  'launch-review': 'Launch review',
  'merge-human-gate': 'Merge gate',
}

/** Business acceptance has its own screen: only it records "accepted", which closes the task. */
export function approvalPath(slug: string, a: { id: string; kind: string; taskId?: string | null }): string {
  return a.kind === 'business-acceptance' && a.taskId
    ? `/orgs/${slug}/tasks/${a.taskId}/acceptance`
    : `/orgs/${slug}/approvals/${a.id}`
}

export type BadgeColor = 'primary' | 'success' | 'warning' | 'error' | 'gray'

export const RUN_COLOR: Record<string, BadgeColor> = {
  queued: 'gray', running: 'primary', done: 'success', failed: 'error', cancelled: 'gray',
}
