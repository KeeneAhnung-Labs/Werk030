// The one place a GitHub issue or PR becomes a card (FBR-24). GitHub owns it; the console keeps a copy (FRN-01).
import { sql } from 'drizzle-orm'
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
}

export async function mirrorItem(tx: Pick<Db, 'insert'>, link: RepoLink, kind: 'issue' | 'pr', item: GitHubItem): Promise<void> {
  const news = {
    status: item.state, title: item.title, url: item.html_url,
    githubUpdatedAt: item.updated_at ? new Date(item.updated_at) : null,
  }
  await tx.insert(cards).values({ orgId: link.orgId, repoLinkId: link.id, githubNumber: item.number, kind, ...news })
    .onConflictDoUpdate({
      target: [cards.repoLinkId, cards.githubNumber, cards.kind],
      set: { ...news, syncedAt: new Date() },
      // Old news that arrives late must not undo newer news
      setWhere: sql`coalesce(excluded.github_updated_at >= ${cards.githubUpdatedAt}, true)`,
    })
}
