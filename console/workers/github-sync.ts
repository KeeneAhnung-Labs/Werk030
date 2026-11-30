// Poll fallback: FNFR-12 ≤10 min cadence. Called by the W3 worker scheduler.
import { useDb } from '../server/db'
import { cards, orgs, repoLinks } from '../server/db/schema'
import { eq, and } from 'drizzle-orm'
import { getInstallationToken } from '../server/utils/github-token'

// shortcut: in-process map; resets on restart. Use DB column when W3 adds the scheduler.
const lastPoll = new Map<string, number>()
const POLL_INTERVAL_MS = 10 * 60 * 1000

async function fetchGitHub(url: string, token: string) {
  const res = await fetch(url, { headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(`GitHub ${url}: ${res.status}`)
  return res.json()
}

export async function syncOrg(orgId: string): Promise<void> {
  const db = useDb()
  const links = await db.select().from(repoLinks).where(eq(repoLinks.orgId, orgId))
  for (const link of links) {
    const token = await getInstallationToken(link.githubInstallationId)
    for (const kind of ['issues', 'pulls'] as const) {
      const items = await fetchGitHub(
        `https://api.github.com/repos/${link.repo}/${kind}?state=open&per_page=100`,
        token,
      ) as Array<Record<string, unknown>>
      for (const item of items) {
        await db.insert(cards).values({
          orgId, repoLinkId: link.id,
          githubNumber: item.number as number,
          kind: kind === 'issues' ? 'issue' : 'pr',
          status: item.state as string,
          title: item.title as string,
          url: item.html_url as string,
          githubUpdatedAt: item.updated_at ? new Date(item.updated_at as string) : null,
        }).onConflictDoUpdate({
          target: [cards.repoLinkId, cards.githubNumber, cards.kind],
          set: { status: item.state as string, title: item.title as string, url: item.html_url as string,
                 githubUpdatedAt: item.updated_at ? new Date(item.updated_at as string) : null, syncedAt: new Date() },
        })
      }
    }
  }
}

export async function pollAll(): Promise<void> {
  const db = useDb()
  const allOrgs = await db.select({ id: orgs.id }).from(orgs)
  const now = Date.now()
  for (const { id } of allOrgs) {
    if ((lastPoll.get(id) ?? 0) + POLL_INTERVAL_MS > now) continue
    lastPoll.set(id, now)
    await syncOrg(id).catch(err => console.error(`syncOrg ${id}:`, err))
  }
}
