// News from GitHub, by webhook or by poll: the same item means the same thing and may arrive twice (FNFR-12, FNFR-22).
import type { RepoLink } from '../db/schema'
import type { Db } from '../db'
import { requestAcceptance } from './acceptance'
import type { Note } from './email'
import { requestLaunchReview } from './launch-review'
import { mirrorItem, type GitHubItem } from './mirror'
import { startSpec } from './start-card'

/**
 * A request filed on GitHub (FBR-10, FBR-11). Starting an agent costs money, so only for people with a hand in the
 * repository: an issue template puts its labels on anybody's issue. Requests from the console start their own agent.
 */
const isRequest = (link: RepoLink, item: GitHubItem) =>
  item.state === 'open' && item.user?.type !== 'Bot'
  && ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(item.author_association ?? '')
  && !!item.created_at && new Date(item.created_at) >= link.createdAt // linking a repository must not start old ones
  && !!item.labels?.some((l) => l.name === 'dept:business' || l.name === 'dept:marketing')

/** Call inside a transaction: all of it or nothing. `mergedAt` is null for anything but a merged PR. Returns who to email. */
export async function ingest(
  tx: Db, link: RepoLink, kind: 'issue' | 'pr', item: GitHubItem, mergedAt?: string | null,
): Promise<Note[]> {
  const cardId = await mirrorItem(tx, link, kind, item, mergedAt)
  if (kind === 'issue' && isRequest(link, item)) await startSpec(tx, { orgId: link.orgId, cardId, actorId: null })
  const notes = kind === 'pr' ? await requestAcceptance(tx, link, item) : []
  // A comment on a PR merged before the repo was linked is no launch
  const launch = mergedAt && new Date(mergedAt) >= link.createdAt && item.labels?.some((l) => l.name === 'release:customer-facing')
  if (launch) notes.push(...await requestLaunchReview(tx, link.orgId, { cardId, url: item.html_url, title: item.title, mergedAt }))
  return notes
}
