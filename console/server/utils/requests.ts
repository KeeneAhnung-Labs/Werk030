// A request from the console: a GitHub issue, then the spec agent (FBR-10 to FBR-12).
import type { RepoLink } from '../db/schema'
import type { Db } from '../db'
import { logActivity } from './activity'
import { issueWriter } from './github-issues'
import { GITHUB, type GitHubIo } from './github-token'
import { mirrorItem } from './mirror'
import { startSpec } from './start-card'

export interface NewRequest { kind: 'business' | 'marketing'; title: string; body: string; detail: object; approverId?: string }

/** `taskId` is null when no spec agent could start: the request exists, and a person has to start one. */
export async function fileRequest(
  db: Db, link: RepoLink, actorId: string, request: NewRequest, io: GitHubIo = GITHUB,
): Promise<{ issueUrl: string; issueNumber: number; taskId: string | null }> {
  const issues = await issueWriter(link, io)
  const issue = await issues.create({ title: request.title, body: request.body, labels: [`dept:${request.kind}`] })
  const taskId = await db.transaction(async (tx) => {
    const cardId = await mirrorItem(tx, link, 'issue', issue)
    await logActivity(tx, {
      orgId: link.orgId, actorId, action: `request.${request.kind}.created`, targetType: 'github_issue',
      detail: { repo: link.repo, issueNumber: issue.number, ...request.detail }, evidenceUrl: issue.html_url,
    })
    return startSpec(tx, { orgId: link.orgId, cardId, actorId, approverId: request.approverId })
  })
  return { issueUrl: issue.html_url, issueNumber: issue.number, taskId }
}
