// The folder a run works in: a clone of its card's repository (FNFR-39), or an empty git
// repository for tasks without a card.
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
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
  card?: { number: number; title: string; url: string }
}

export interface Workspace { dir: string; base: string }

type Mint = typeof getInstallationToken

export async function repoFor(db: Db, task: Task, mint: Mint = getInstallationToken): Promise<RunSource | null> {
  if (!task.cardId) return null
  const [row] = await db.select({
    number: cards.githubNumber, title: cards.title, cardUrl: cards.url,
    repo: repoLinks.repo, branch: repoLinks.defaultBranch, installation: repoLinks.githubInstallationId,
  }).from(cards)
    .innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
    .where(and(eq(cards.id, task.cardId), eq(cards.orgId, task.orgId), eq(repoLinks.orgId, task.orgId)))
  if (!row) throw new Error('the task\'s card or repository link was not found')
  if (!REPO_NAME.test(row.repo)) throw new Error(`not an owner/name repository: ${row.repo}`)
  // Read-only and this repository only: the run cannot push (FNFR-33)
  const token = await mint(row.installation, { repositories: [row.repo.split('/')[1]], permissions: { contents: 'read' } })
  return {
    url: `https://github.com/${row.repo}.git`, branch: row.branch, token,
    card: { number: row.number, title: row.title, url: row.cardUrl },
  }
}

/** git settings passed by environment: the token is not in argv or in the clone's config. */
function gitEnv(token?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  if (!token) return env
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
  return { ...env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}` }
}

const git = async (dir: string, ...args: string[]) => (await exec('git', args, { cwd: dir })).stdout.trim()

export async function prepareWorkspace(runId: string, source: RunSource | null): Promise<Workspace> {
  const dir = await mkdtemp(join(tmpdir(), `factory-run-${runId}-`))
  try {
    if (source) {
      await exec('git', ['clone', '-q', '--depth', '1', '--branch', source.branch, source.url, dir], { env: gitEnv(source.token), timeout: 600_000 })
      await git(dir, 'checkout', '-q', '-b', `factory/run-${runId.slice(0, 8)}`)
    } else {
      await git(dir, 'init', '-q')
      await git(dir, '-c', 'user.email=agent@factory', '-c', 'user.name=Agent', 'commit', '-q', '--allow-empty', '-m', `Factory-Run: ${runId}`)
    }
    return { dir, base: await git(dir, 'rev-parse', 'HEAD') }
  } catch (err) {
    await rm(dir, { recursive: true, force: true })
    throw err
  }
}

/** Remove the folder, unless the agent left commits or changes in it: then keep it and return its path. */
export async function releaseWorkspace({ dir, base }: Workspace): Promise<string | null> {
  let untouched = false
  try {
    untouched = (await git(dir, 'status', '--porcelain')) === '' && (await git(dir, 'rev-parse', 'HEAD')) === base
  } catch { /* unreadable: keep it rather than lose work */ }
  // shortcut: kept folders sit in the temp directory until the system clears it; publish them as draft PRs next
  if (!untouched) return dir
  await rm(dir, { recursive: true, force: true }).catch(() => null)
  return null
}
