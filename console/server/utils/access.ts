// Who may touch an org. Pure, so it is testable without a server or database.

const WRITE_ROLES = ['owner', 'engineer', 'approver', 'marketing']

// Tolerates repeated slashes and prefix casing so the guard is never narrower than the router.
export function orgSlugFromPath(path: string): string | null {
  const clean = path.split('?')[0]!.replace(/\/{2,}/g, '/')
  return /^\/api\/orgs\/([^/]+)/i.exec(clean)?.[1] ?? null
}

// Agent bearer tokens are accepted on /api/orgs/:slug/messages and below, nowhere else (FADR-09 §5).
// Same slash and case tolerance as orgSlugFromPath, so the two guards never disagree.
export function isAgentPath(path: string): boolean {
  return /^\/api\/orgs\/[^/]+\/messages(\/|$)/i.test(path.split('?')[0]!.replace(/\/{2,}/g, '/'))
}

export function canAccess(role: string, method: string): boolean {
  return method === 'GET' || method === 'HEAD' || WRITE_ROLES.includes(role)
}
