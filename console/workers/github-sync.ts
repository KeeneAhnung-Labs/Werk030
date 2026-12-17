// Poll fallback for lost webhooks (FNFR-12: at most 10 min behind). GitHub does not resend a failed delivery by itself.
import { useDb, type Db } from '../server/db'
import type { RepoLink } from '../server/db/schema'
import { sendNotes } from '../server/utils/email'
import { ingest } from '../server/utils/github-ingest'
import { GITHUB, type GitHubIo } from '../server/utils/github-token'
import type { GitHubItem } from '../server/utils/mirror'
import { dueRepos, markSynced } from '../server/utils/repo-links'

const EVERY_MS = 9 * 60_000 // the scheduler looks once a minute, so 10 min at most
const OVERLAP_MS = 5 * 60_000 // GitHub's clock and ours differ; reading an item twice is harmless
const PAGE = 100

/** The issues list holds PRs too, marked by `pull_request`. */
type ListItem = GitHubItem & { pull_request?: { merged_at?: string | null } }

/** Everything that changed since the last read; the first time also everything open, however old. */
export async function syncRepo(db: Db, link: RepoLink, io: GitHubIo = GITHUB): Promise<void> {
  const startedAt = new Date()
  const token = await io.mint(link.githubInstallationId, {
    repositories: [link.repo.split('/')[1]!], permissions: { issues: 'read', pull_requests: 'read' },
  })
  async function read<T>(path: string): Promise<T> {
    const res = await io.fetch(`https://api.github.com/repos/${link.repo}/${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path.split('?')[0]} of ${link.repo}`)
    return await res.json() as T
  }
  const since = link.syncedAt ? new Date(link.syncedAt.getTime() - OVERLAP_MS) : link.createdAt
  const wanted = [`state=all&since=${since.toISOString()}`, ...(link.syncedAt ? [] : ['state=open'])]
  for (const query of wanted) {
    for (let page = 1; ; page++) {
      const items = await read<ListItem[]>(`issues?${query}&sort=updated&direction=asc&per_page=${PAGE}&page=${page}`)
      for (const item of items) {
        if (item.pull_request && item.state === 'open') item.head = (await read<GitHubItem>(`pulls/${item.number}`)).head
        sendNotes(await db.transaction((tx) => ingest(tx, link, item.pull_request ? 'pr' : 'issue', item, item.pull_request?.merged_at)))
      }
      if (items.length < PAGE) break
    }
  }
  // Only now: a read that failed halfway starts again from the same point
  await markSynced(db, link.id, startedAt)
}

let polling = false

/** Called once a minute by the workers. One repository that fails does not hold up the others. */
export async function pollGitHub(db: Db = useDb(), io: GitHubIo = GITHUB): Promise<void> {
  if (polling) return
  polling = true
  try {
    for (const link of await dueRepos(db, new Date(Date.now() - EVERY_MS))) {
      await syncRepo(db, link, io).catch((err) => console.error(`[github sync] ${link.repo}:`, err instanceof Error ? err.message : err))
    }
  } finally {
    polling = false
  }
}
