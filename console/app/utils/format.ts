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
  'agent-ask': 'Agent question',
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

export interface ProposedCard { title: string; problem: string; context: string; fix: string; acceptance_criteria: string[]; risk: string; cites: string[] }
/** Where each text goes is the reader's business; these names match crews/crews/launch.py. */
export const LAUNCH_DRAFTS = { release_note: 'Release note', changelog: 'Changelog entry', social_post: 'Social post', customer_message: 'Customer message' } as const
export interface ApprovalPayload { drafts?: Record<keyof typeof LAUNCH_DRAFTS, string>; cards?: ProposedCard[]; issue_url?: string; request?: { number: number; title: string; url: string }; pr_url?: string; issue_title?: string; reason?: string; text?: string; from?: string }

const ASK_REASONS: Record<string, string> = {
  'thread-cap': 'The agents reached the message limit on this task without settling it.',
}

/** What a person can look at before deciding. `reviewable` is false when there is nothing, so Approve stays off. */
export function approvalDetails(payload: ApprovalPayload | null | undefined) {
  const cards = payload?.cards ?? []
  // written by webhooks and agents: only https links become clickable
  const web = (url?: string) => (url?.startsWith('https://') ? url : undefined)
  const prUrl = web(payload?.pr_url)
  const note = payload?.text ?? (payload?.reason ? ASK_REASONS[payload.reason] ?? payload.reason : undefined)
  return { cards, drafts: payload?.drafts, prUrl, issueUrl: web(payload?.issue_url), request: web(payload?.request?.url) && payload?.request, title: payload?.issue_title, from: payload?.from, note, reviewable: cards.length > 0 || !!prUrl || !!note }
}

/** The last GitHub pull request address in a run's report; the worker appends its own at the end. */
export const pullRequestLink = (text: string | null | undefined) =>
  text?.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g)?.at(-1)
