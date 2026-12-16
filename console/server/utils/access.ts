// Who may touch an org. Pure, so it is testable without a server or database.

const MEMBERS = ['owner', 'engineer', 'approver', 'marketing']
const DEV = ['owner', 'engineer']
const OWNER = ['owner']

/**
 * Who may write where: the RACI in docs/01-BRD.md §4.3. `*` is an id. A route that is not listed refuses everyone,
 * so a new one cannot be open by accident. A route may check more than this, never less.
 */
const WRITES: Record<string, string[]> = {
  // Hire, change, pause and retire agents, and the org's own setup (FBR-47, FBR-44)
  'POST agents': OWNER, 'PATCH agents/*': OWNER, 'DELETE agents/*': OWNER,
  'POST agents/*/pause': OWNER, 'POST agents/*/resume': OWNER, 'POST agents/*/undo': OWNER,
  'POST pause': OWNER, 'POST resume': OWNER, 'POST repos': OWNER, 'PATCH settings': OWNER,
  // Money and agent work: start, stop, reassign, schedule (D1, FBR-26, FBR-41)
  'POST budgets': DEV, 'PATCH budgets/*': DEV,
  'POST cards/*/start': DEV, 'POST runs/*/stop': DEV, 'POST tasks/*/assign': DEV,
  'POST routines': DEV, 'PATCH routines/*': DEV, 'DELETE routines/*': DEV,
  // Asking, answering and handing over. Who decides an approval depends on its kind: see canDecide.
  'POST requests/*': MEMBERS, 'POST approvals': MEMBERS, 'POST lessons': MEMBERS, 'POST tasks/*/handoff': MEMBERS,
  // These two check for themselves: the accountable person only, and agents only
  'POST agent-tokens': MEMBERS, 'POST messages': MEMBERS, 'POST messages/*': MEMBERS,
}

/** Who decides each kind of approval (BRD §4.3). The owner can step in for the approver and for marketing. */
const DECIDERS: Record<string, string[]> = {
  'spec-approval': ['owner', 'approver'],
  'business-acceptance': ['owner', 'approver'],
  'launch-review': ['owner', 'marketing'],
  'merge-human-gate': OWNER,
  'agent-ask': MEMBERS, // a question goes to the person accountable for the agent, whatever their role
}

const clean = (path: string) => path.split('?')[0]!.replace(/\/{2,}/g, '/')

// Tolerates repeated slashes and prefix casing so the guard is never narrower than the router.
export function orgSlugFromPath(path: string): string | null {
  return /^\/api\/orgs\/([^/]+)/i.exec(clean(path))?.[1] ?? null
}

// Agent bearer tokens are accepted on /api/orgs/:slug/messages and below, nowhere else (FADR-09 §5).
// Same slash and case tolerance as orgSlugFromPath, so the two guards never disagree.
export function isAgentPath(path: string): boolean {
  return /^\/api\/orgs\/[^/]+\/messages(\/|$)/i.test(clean(path))
}

export function canAccess(role: string, method: string, path: string): boolean {
  if (method === 'GET' || method === 'HEAD') return true
  const [what, id, ...rest] = clean(path).split('/').slice(4).filter(Boolean)
  return WRITES[`${method} ${[what, id && '*', ...rest].filter(Boolean).join('/')}`]?.includes(role) ?? false
}

export const canDecide = (role: string, kind: string): boolean => DECIDERS[kind]?.includes(role) ?? false
