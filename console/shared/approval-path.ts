/** Business acceptance has its own screen: only it records "accepted", which closes the task. */
export function approvalPath(slug: string, a: { id: string; kind: string; taskId?: string | null }): string {
  return a.kind === 'business-acceptance' && a.taskId
    ? `/orgs/${slug}/tasks/${a.taskId}/acceptance`
    : `/orgs/${slug}/approvals/${a.id}`
}
