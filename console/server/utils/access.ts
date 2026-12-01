// Who may touch an org. Pure, so it is testable without a server or database.

const WRITE_ROLES = ['owner', 'engineer', 'approver', 'marketing']

// Tolerates repeated slashes and prefix casing so the guard is never narrower than the router.
export function orgSlugFromPath(path: string): string | null {
  const clean = path.split('?')[0]!.replace(/\/{2,}/g, '/')
  return /^\/api\/orgs\/([^/]+)/i.exec(clean)?.[1] ?? null
}

export function canAccess(role: string, method: string): boolean {
  return method === 'GET' || method === 'HEAD' || WRITE_ROLES.includes(role)
}
