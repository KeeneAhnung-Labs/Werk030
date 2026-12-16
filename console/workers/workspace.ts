// The folder a run works in: a clone of its card's repository (FNFR-39), or an empty git
// repository for tasks without a card. The git directory sits beside the folder, not in it: the
// agent gets it read-only, so the worker can still trust its config when it commits and pushes.
import { execFile } from 'node:child_process'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { and, eq } from 'drizzle-orm'
import { cards, repoLinks, type Task } from '../server/db/schema'
import type { Db } from '../server/db/index'
import { getInstallationToken } from '../server/utils/github-token'

const exec = promisify(execFile)
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/

export interface RunSource {
  url: string
  branch: string
  token?: string
  repo?: string
  installation?: number
  card?: { number: number; title: string; url: string; body?: string }
  /** Public nickname of the person who answers for the run, never their name. */
  person?: string
}

export interface GitHubIo {
  mint: typeof getInstallationToken
  fetch: (url: string, init: RequestInit) => Promise<Response>
}

export const GITHUB: GitHubIo = { mint: getInstallationToken, fetch: (url, init) => fetch(url, init) }

export interface Workspace { root: string; dir: string; gitDir: string; base: string }

/** The issue's text, read when the run starts: GitHub owns it, so it is not stored here (FRN-01). */
async function issueBody(repo: string, number: number, token: string, io: GitHubIo): Promise<string> {
  const res = await io.fetch(`https://api.github.com/repos/${repo}/issues/${number}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`could not read issue #${number} from GitHub: ${res.status}`)
  return (await res.json() as { body?: string | null }).body ?? ''
}

export async function repoFor(db: Db, task: Task, io: GitHubIo = GITHUB): Promise<RunSource | null> {
  if (!task.cardId) return null
  const [row] = await db.select({
    number: cards.githubNumber, title: cards.title, cardUrl: cards.url,
    repo: repoLinks.repo, branch: repoLinks.defaultBranch, installation: repoLinks.githubInstallationId,
  }).from(cards)
    .innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
    .where(and(eq(cards.id, task.cardId), eq(cards.orgId, task.orgId), eq(repoLinks.orgId, task.orgId)))
  if (!row) throw new Error('the task\'s card or repository link was not found')
  if (!REPO_NAME.test(row.repo)) throw new Error(`not an owner/name repository: ${row.repo}`)
  // Read-only and this repository only; publishing mints its own token after the agent has exited (FNFR-33)
  const token = await io.mint(row.installation, { repositories: [row.repo.split('/')[1]], permissions: { contents: 'read', issues: 'read' } })
  return {
    url: `https://github.com/${row.repo}.git`, branch: row.branch, token, repo: row.repo, installation: row.installation,
    card: { number: row.number, title: row.title, url: row.cardUrl, body: await issueBody(row.repo, row.number, token, io) },
  }
}

/** git settings passed by environment: the token is not in argv or in the clone's config. */
function gitEnv(token?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  if (!token) return env
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
  return { ...env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}` }
}

/** git on the worker, over a folder an agent wrote in: the trusted git dir, no hooks, no fsmonitor. */
export async function git(ws: Pick<Workspace, 'dir' | 'gitDir'>, args: string[], token?: string): Promise<string> {
  const safe = [`--git-dir=${ws.gitDir}`, `--work-tree=${ws.dir}`, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false']
  const { stdout } = await exec('git', [...safe, ...args], { cwd: ws.dir, env: gitEnv(token), maxBuffer: 50 * 1024 * 1024, timeout: 600_000 })
  return stdout.trim()
}

export async function prepareWorkspace(runId: string, source: RunSource | null): Promise<Workspace> {
  // realpath: the container mounts must name the real folder (macOS /var is a link)
  const root = await realpath(await mkdtemp(join(tmpdir(), `factory-run-${runId}-`)))
  const dir = join(root, 'work')
  const gitDir = join(root, 'git')
  try {
    if (source) {
      await exec('git', ['clone', '-q', '--depth', '1', '--branch', source.branch, `--separate-git-dir=${gitDir}`, source.url, dir], { env: gitEnv(source.token), timeout: 600_000 })
      await git({ dir, gitDir }, ['checkout', '-q', '-b', branchFor(runId)])
    } else {
      await exec('git', ['init', '-q', `--separate-git-dir=${gitDir}`, dir])
      await git({ dir, gitDir }, ['-c', 'user.email=agent@factory.invalid', '-c', 'user.name=Agent', 'commit', '-q', '--allow-empty', '-m', `Factory-Run: ${runId}`])
    }
    return { root, dir, gitDir, base: await git({ dir, gitDir }, ['rev-parse', 'HEAD']) }
  } catch (err) {
    await rm(root, { recursive: true, force: true })
    throw err
  }
}

export const branchFor = (runId: string) => `factory/run-${runId.slice(0, 8)}`

/** Call before the worker runs git on an agent's folder: a nested repository's config can run commands. */
export async function dropNestedRepos(ws: Workspace): Promise<void> {
  await exec('find', [ws.dir, '-iname', '.git', '-prune', '-exec', 'rm', '-rf', '{}', '+'])
  await writeFile(join(ws.dir, '.git'), `gitdir: ${ws.gitDir}\n`)
}

/** Remove the workspace, unless it holds work that was not published: then keep it and return its path. */
export async function releaseWorkspace(ws: Workspace, published = false): Promise<string | null> {
  let done = published
  if (!done) {
    try {
      done = (await git(ws, ['status', '--porcelain'])) === '' && (await git(ws, ['rev-parse', 'HEAD'])) === ws.base
    } catch { /* unreadable: keep it rather than lose work */ }
  }
  // shortcut: kept folders sit in the temp directory until the system clears it
  if (!done) return ws.dir
  await rm(ws.root, { recursive: true, force: true }).catch(() => null)
  return null
}
