// Issue writes as the factory's GitHub App.
import type { RepoLink } from '../db/schema'
import { GITHUB, type GitHubIo } from './github-token'
import { neutraliseMentions } from './mentions'
import type { GitHubItem } from './mirror'

export interface IssueText { title?: string; body?: string; labels?: string[]; state?: 'closed'; state_reason?: 'not_planned' }

/** Writes issues in one linked repository, with a token for that repository and nothing else (FNFR-33). `on`: GitHub has a separate permission for comments on a pull request. */
export async function issueWriter(link: Pick<RepoLink, 'repo' | 'githubInstallationId'>, io: GitHubIo = GITHUB, on: 'issues' | 'pull_requests' = 'issues') {
  const token = await io.mint(link.githubInstallationId, { repositories: [link.repo.split('/')[1]!], permissions: { [on]: 'write' } })
  async function call<T>(method: string, path: string, body: object): Promise<T> {
    const res = await io.fetch(`https://api.github.com/repos/${link.repo}/issues${path}`, {
      method, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for issues${path}`)
    return await res.json() as T
  }
  return {
    create: (text: IssueText) => call<GitHubItem & { id: number }>('POST', '', text),
    edit: (number: number, text: IssueText) => call<GitHubItem>('PATCH', `/${number}`, text),
    // Comments carry what an agent or an approver wrote: it pings nobody
    comment: (number: number, body: string) => call('POST', `/${number}/comments`, { body: neutraliseMentions(body) }),
    label: (number: number, labels: string[]) => call('POST', `/${number}/labels`, { labels }),
    addSubIssue: (number: number, childId: number) => call('POST', `/${number}/sub_issues`, { sub_issue_id: childId }),
  }
}
