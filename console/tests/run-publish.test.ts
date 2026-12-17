// Publishing against a real local remote: one commit, one branch, one draft PR, nothing executed
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropNestedRepos, prepareWorkspace, releaseWorkspace } from '../workers/workspace'
import type { GitHubIo } from '../server/utils/github-token'
import { berlinName } from '../shared/nickname'
import { publishRun } from '../workers/publish'
import type { Run } from '../server/db/schema'

const root = mkdtempSync(join(tmpdir(), 'factory-pub-test-'))
const remote = join(root, 'remote.git')
const source = { url: `file://${remote}`, branch: 'main', repo: 'acme/web', installation: 9, card: { number: 7, title: 'Add a thing', url: 'http://x/7' } }
const run = (id: string) => ({ id: `${id}-2222-3333-4444-555555555555` }) as Run
const remoteGit = (...a: string[]) => execFileSync('git', ['--git-dir', remote, ...a]).toString()
const savedKey = process.env.ANTHROPIC_API_KEY
const minted: unknown[] = []
const sent: { url: string; body: Record<string, unknown> }[] = []
const io: GitHubIo = {
  mint: async (...a) => { minted.push(a); return 'write-token' },
  fetch: async (url, init) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    return Response.json({ html_url: 'https://example.test/pr/2' }, { status: 201 })
  },
}

beforeAll(() => {
  const seed = join(root, 'seed')
  execFileSync('git', ['init', '-q', '-b', 'main', seed])
  writeFileSync(join(seed, 'product.txt'), 'hello\n')
  execFileSync('git', ['-C', seed, 'add', '.'])
  execFileSync('git', ['-C', seed, '-c', 'user.name=T', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'])
  execFileSync('git', ['clone', '-q', '--bare', seed, remote])
  process.env.ANTHROPIC_API_KEY = 'sk-test-model-key'
})

afterAll(() => {
  if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = savedKey
  rmSync(root, { recursive: true, force: true })
})

/** What a hostile agent could leave behind to run code on the worker. */
function plantTraps(dir: string, marker: string) {
  const nested = join(dir, 'vendor')
  mkdirSync(nested)
  execFileSync('git', ['init', '-q', nested])
  const script = join(nested, 'run.sh')
  writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`)
  chmodSync(script, 0o755)
  execFileSync('git', ['-C', nested, 'config', 'core.fsmonitor', script])
  rmSync(join(dir, '.git'))
  execFileSync('git', ['init', '-q', dir])
  execFileSync('git', ['-C', dir, 'config', 'core.fsmonitor', script])
  writeFileSync(join(dir, '.git', 'hooks', 'pre-push'), `#!/bin/sh\ntouch '${marker}'\n`)
  chmodSync(join(dir, '.git', 'hooks', 'pre-push'), 0o755)
}

test('a person always gets the same Berlin name, first letters matching', () => {
  const ids = Array.from({ length: 500 }, () => crypto.randomUUID())
  for (const id of ids) {
    const [first, last] = berlinName(id).split(' ')
    expect(first![0]).toBe(last![0])
    expect(berlinName(id)).toBe(berlinName(id))
  }
  expect(new Set(ids.map(berlinName)).size).toBeGreaterThan(80)
})

describe('publishing a run', () => {
  test('commits, pushes the run branch and opens a draft PR without running anything the agent left', async () => {
    const ws = await prepareWorkspace(run('aaaaaaaa').id, source)
    const marker = join(root, 'executed')
    writeFileSync(join(ws.dir, 'made.txt'), 'new\n')
    plantTraps(ws.dir, marker)
    await dropNestedRepos(ws)

    const url = await publishRun(ws, { ...source, person: 'Bolle Bulette' }, run('aaaaaaaa'), 'Done. Thanks @someone', io)

    expect(url).toBe('https://example.test/pr/2')
    expect(existsSync(marker)).toBe(false)
    const commit = remoteGit('log', '-1', '--format=%an|%B', 'factory/run-aaaaaaaa')
    expect(commit).toStartWith('Factory agent|Add a thing (#7)')
    expect(commit).toContain(`Factory-Run: ${run('aaaaaaaa').id}`)
    expect(remoteGit('show', 'factory/run-aaaaaaaa:made.txt')).toBe('new\n')
    expect(minted).toEqual([[9, { repositories: ['web'], permissions: { contents: 'write', pull_requests: 'write' } }]])
    expect(sent[0].url).toBe('https://api.github.com/repos/acme/web/pulls')
    expect(sent[0].body).toMatchObject({ head: 'factory/run-aaaaaaaa', base: 'main', draft: true })
    expect(sent[0].body.body).toContain('`@someone`')
    expect(sent[0].body.body).toContain('Accountable person: **Bolle Bulette**')
    await releaseWorkspace(ws, true)
    expect(existsSync(ws.root)).toBe(false)
  })

  test('a change that holds the model credential is not pushed', async () => {
    const ws = await prepareWorkspace(run('bbbbbbbb').id, source)
    writeFileSync(join(ws.dir, 'leak.txt'), 'sk-test-model-key\n')
    await expect(publishRun(ws, source, run('bbbbbbbb'), '', io)).rejects.toThrow('credential')
    expect(remoteGit('branch', '--list', 'factory/run-bbbbbbbb')).toBe('')
    await releaseWorkspace(ws, true)
  })

  test('nothing changed: nothing minted, pushed or opened', async () => {
    const ws = await prepareWorkspace(run('cccccccc').id, source)
    const before = minted.length
    expect(await publishRun(ws, source, run('cccccccc'), '', io)).toBeNull()
    expect(minted).toHaveLength(before)
    expect(await releaseWorkspace(ws)).toBeNull()
  })
})
