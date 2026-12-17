// What the agent changed becomes one commit on the run's branch and a draft pull request, made by
// the worker as the factory's GitHub App (FNFR-39). The agent never holds a token that can write.
import { neutraliseMentions } from '../server/utils/mentions'
import type { Run } from '../server/db/schema'
import { GITHUB, type GitHubIo } from '../server/utils/github-token'
import { branchFor, git, type RunSource, type Workspace } from './workspace'
import { SECRET_ENV } from './sandbox'

/** The card's criteria, unticked, where QA puts its proof (skills/factory-board/references/writing-standard.md). */
function criteria(card: RunSource['card']): string[] {
  const section = card?.body?.split(/^## Acceptance Criteria\s*$/im)[1]?.split(/^#{1,2} /m)[0] ?? ''
  const items = [...section.matchAll(/^\s*[-*] (?:\[[ xX]\] )?(.+)$/gm)].map((m) => `- [ ] ${neutraliseMentions(m[1]!.trim())}`)
  return items.length ? ['## Acceptance criteria', '<!-- factory:ac -->', ...items, '<!-- /factory:ac -->', ''] : []
}

function body(run: Run, source: RunSource, report: string): string {
  const card = source.card ? `Refs #${source.card.number}. ` : ''
  return [
    '## Outcome', '', `${card}Changes an agent made in console run \`${run.id}\`.`, '',
    source.person
      ? `Accountable person: **${source.person}** (a factory nickname; the console shows who it is).`
      : 'Accountable person: none set.', '',
    ...criteria(source.card),
    '## Risk', '', 'No person has reviewed or tested this.',
    'Lane: not classified — treat as red until a person sets it.', '',
    '## Evidence', '', 'The agent\'s closing message, not verified:', '',
    ...neutraliseMentions(report).split('\n').map((line) => `> ${line}`),
  ].join('\n')
}

// shortcut: a plain match; an encoded copy of a credential gets through
function assertNoCredential(text: string): void {
  if (SECRET_ENV.some((name) => process.env[name] && text.includes(process.env[name]!))) {
    throw new Error('the change contains a model credential: not published')
  }
}

/** Returns the draft PR's URL, or null when the agent changed nothing. */
export async function publishRun(
  ws: Workspace, source: RunSource, run: Run, report: string, io: GitHubIo = GITHUB,
): Promise<string | null> {
  // slice: GitHub refuses a title over 256 characters, and by then the branch is pushed
  const title = source.card ? `${neutraliseMentions(source.card.title).slice(0, 240)} (#${source.card.number})` : `Factory run ${run.id.slice(0, 8)}`
  await git(ws, ['add', '-A'])
  if (await git(ws, ['status', '--porcelain'])) {
    await git(ws, ['-c', 'user.name=Factory agent', '-c', 'user.email=agent@factory.invalid',
      'commit', '-q', '--no-verify', '-m', `${title}\n\nFactory-Run: ${run.id}`])
  }
  if ((await git(ws, ['rev-parse', 'HEAD'])) === ws.base) return null

  assertNoCredential(`${await git(ws, ['diff', '--text', ws.base, 'HEAD'])}\n${report}`)
  const repo = source.repo!
  const token = await io.mint(source.installation!, {
    repositories: [repo.split('/')[1]], permissions: { contents: 'write', pull_requests: 'write' },
  })
  const head = branchFor(run.id)
  await git(ws, ['push', '-q', source.url, `HEAD:refs/heads/${head}`], token)

  const res = await io.fetch(`https://api.github.com/repos/${repo}/pulls`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ title, head, base: source.branch, body: body(run, source, report), draft: true }),
  })
  const json = await res.json() as { html_url?: string; message?: string }
  if (!res.ok || !json.html_url) throw new Error(`branch ${head} pushed, but no PR: ${res.status} ${json.message ?? ''}`)
  return json.html_url
}
