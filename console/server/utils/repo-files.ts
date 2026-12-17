// Reads from a linked repository for the console's pages: the reader needs no GitHub account (D2).
import type { RepoLink } from '../db/schema'
import { repoImage } from './delivery'
import { GITHUB, type GitHubIo } from './github-token'

type Link = Pick<RepoLink, 'repo' | 'githubInstallationId'>
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

/** A reader for one repository. `what` is the only permission its token gets. */
async function reader(link: Link, what: 'contents' | 'pull_requests', io: GitHubIo) {
  const token = await io.mint(link.githubInstallationId, { repositories: [link.repo.split('/')[1]!], permissions: { [what]: 'read' } })
  return (path: string, accept = 'application/vnd.github+json') => io.fetch(`https://api.github.com/repos/${link.repo}/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(15_000),
  })
}

/** The text of each pull request, "" for one GitHub would not give. */
export async function pullRequestTexts(link: Link, numbers: number[], io: GitHubIo = GITHUB): Promise<string[]> {
  const get = await reader(link, 'pull_requests', io)
  return Promise.all(numbers.map(async (n) => {
    const res = await get(`pulls/${n}`)
    return res.ok ? (await res.json() as { body?: string | null }).body ?? '' : ''
  }))
}

/** An image committed in this repository, or null. Anything else is refused: this reads with the factory's access. */
export async function readRepoImage(link: Link, url: unknown, io: GitHubIo = GITHUB): Promise<{ type: string; bytes: Buffer } | null> {
  const image = typeof url === 'string' ? repoImage(url, link.repo) : null
  if (!image) return null
  const get = await reader(link, 'contents', io)
  const res = await get(`contents/${encodeURI(image.path)}?ref=${image.ref}`, 'application/vnd.github.raw+json')
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for an image of ${link.repo}`)
  return { type: TYPES[image.path.split('.').at(-1)!.toLowerCase()]!, bytes: Buffer.from(await res.arrayBuffer()) }
}
