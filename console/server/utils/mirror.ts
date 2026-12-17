// The one place a GitHub issue or PR becomes a card (FBR-24). GitHub owns it; the console keeps a copy (FRN-01).
import { and, eq, sql } from 'drizzle-orm'
import { cards, type RepoLink } from '../db/schema'
import type { Db } from '../db'

/** What the webhook and the REST API both say about an issue or a PR. */
export interface GitHubItem {
  number: number
  title: string
  html_url: string
  state: string
  updated_at?: string | null
  labels?: Array<{ name: string }>
  created_at?: string
  /** What the author is to the repository: OWNER, MEMBER, COLLABORATOR, or an outsider. */
  author_association?: string
  user?: { type?: string } | null
  body?: string | null
  // Pull requests only. The issues list has no `head`: the poll reads the pull request for it.
  draft?: boolean
  head?: { sha: string; repo?: { full_name: string } | null }
}

/** Returns the card's id. */
export async function mirrorItem(tx: Pick<Db, 'insert' | 'select'>, link: RepoLink, kind: 'issue' | 'pr', item: GitHubItem, mergedAt?: string | null): Promise<string> {
  const news = {
    status: item.state, title: item.title, url: item.html_url, labels: (item.labels ?? []).map((l) => l.name),
    githubUpdatedAt: item.updated_at ? new Date(item.updated_at) : null,
  }
  await tx.insert(cards).values({ orgId: link.orgId, repoLinkId: link.id, githubNumber: item.number, kind, ...news, mergedAt: mergedAt ? new Date(mergedAt) : null })
    .onConflictDoUpdate({
      target: [cards.repoLinkId, cards.githubNumber, cards.kind],
      set: { ...news, ...(mergedAt && { mergedAt: new Date(mergedAt) }), syncedAt: new Date() },
      // Old news that arrives late must not undo newer news
      setWhere: sql`coalesce(excluded.github_updated_at >= ${cards.githubUpdatedAt}, true)`,
    })
  const [card] = await tx.select({ id: cards.id }).from(cards)
    .where(and(eq(cards.repoLinkId, link.id), eq(cards.githubNumber, item.number), eq(cards.kind, kind)))
  return card!.id
}
