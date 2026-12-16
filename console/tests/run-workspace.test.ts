// One agent run: the sandbox call, what gets published, what is kept. `docker` is a stand-in.
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runWithAdapter, type RunControl } from '../workers/adapter'
import type { Run, Task } from '../server/db/schema'
import { allowedHosts } from '../workers/egress'
import { stubDocker } from './stub-docker'

const root = mkdtempSync(join(tmpdir(), 'factory-ws-test-'))
const saved = { PATH: process.env.PATH, key: process.env.ANTHROPIC_API_KEY, token: process.env.RUN_TOKEN_SECRET }
const run = { id: '11111111-2222-3333-4444-555555555555', model: 'claude-haiku-test' } as Run
const task = { status: 'pending', handoff: null } as Task
const source = { url: '', branch: 'main', repo: 'acme/web', installation: 1, card: { number: 7, title: 'Add a thing', url: 'http://x/7' } }
const read = (name: string) => readFileSync(join(root, name), 'utf8')
const published: string[] = []
const control = (over: Partial<RunControl> = {}): RunControl => ({
  signal: new AbortController().signal,
  stopped: async () => false,
  publish: async (ws) => { published.push(readFileSync(join(ws.dir, 'made.txt'), 'utf8')); return 'https://example.test/pr/1' },
  ...over,
})
const edit = 'echo new > made.txt'
const kept: string[] = []
const keptDir = (exitState: string) => { const dir = exitState.split('changes kept in ')[1]; kept.push(dir); return dir }

beforeAll(() => {
  const repo = join(root, 'repo')
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=T', '-c', 'user.email=t@t', ...a])
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  writeFileSync(join(repo, 'product.txt'), 'hello\n')
  git('add', '.'); git('commit', '-q', '-m', 'init')
  source.url = `file://${repo}`
  Object.assign(process.env, { PATH: `${root}:${saved.PATH}`, ANTHROPIC_API_KEY: 'sk-test-model-key', RUN_TOKEN_SECRET: 'worker-only-secret' })
})

afterAll(() => {
  for (const [name, value] of [['PATH', saved.PATH], ['ANTHROPIC_API_KEY', saved.key], ['RUN_TOKEN_SECRET', saved.token]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value
  }
  // a kept folder is <temp>/factory-run-…/work: remove the run's whole folder
  for (const dir of [root, ...kept.map((d) => dirname(d))]) rmSync(dir, { recursive: true, force: true })
})

describe('agent run', () => {
  test('the agent gets a clone in a locked-down container, may edit, and no secret is in argv', async () => {
    stubDocker(root)
    const result = await runWithAdapter(run, task, source, control({ publish: async () => null }))
    const args = read('args')
    expect(read('files')).toContain('product.txt')
    expect(args).toContain('--pull=never')
    expect(args).toContain('--cap-drop=ALL')
    expect(args).toMatch(/\/git:\S+\/git:ro\n/)
    expect(args).toContain('--permission-mode\nbypassPermissions')
    expect(args).toContain('--model\nclaude-haiku-test')
    expect(args).toContain('Card #7\n')
    expect(args).toMatch(/BEGIN \w+ issue title\nAdd a thing\nEND/)
    expect(args).toContain('-e\nANTHROPIC_API_KEY')
    expect(args).not.toContain('sk-test-model-key')
    expect(args).not.toContain('RUN_TOKEN_SECRET')
    expect(result).toMatchObject({ cost: 0.25, tokens: { input: 15, output: 3 }, exitState: 'done: all good, ping @someone' })
    expect(existsSync(read('cwd').trim())).toBe(false)
  })

  test('changes are published and the folder is removed', async () => {
    stubDocker(root, { extra: edit })
    const result = await runWithAdapter(run, task, source, control())
    expect(published).toEqual(['new\n'])
    expect(result.exitState).toEndWith('draft PR https://example.test/pr/1')
    expect(existsSync(read('cwd').trim())).toBe(false)
  })

  test('a failed publish is an error, keeps the cost and keeps the work', async () => {
    stubDocker(root, { extra: edit })
    const result = await runWithAdapter(run, task, source, control({ publish: async () => { throw new Error('no push right') } }))
    expect(result.exitState).toStartWith('error: publish failed: no push right')
    expect(result.cost).toBe(0.25)
    expect(existsSync(join(keptDir(result.exitState), 'made.txt'))).toBe(true)
  })

  test('a stopped or failed run is never published', async () => {
    const before = published.length
    stubDocker(root, { extra: edit })
    const stopped = await runWithAdapter(run, task, source, control({ stopped: async () => true }))
    stubDocker(root, { extra: edit, isError: true })
    const failed = await runWithAdapter(run, task, source, control())
    expect(published).toHaveLength(before)
    expect(existsSync(keptDir(stopped.exitState))).toBe(true)
    expect(failed.exitState).toStartWith('error: ')
    expect(existsSync(keptDir(failed.exitState))).toBe(true)
    expect(failed.cost).toBe(0.25)
  })

  test('a clone that fails raises', async () => {
    await expect(runWithAdapter(run, task, { url: `file://${root}/nope`, branch: 'main' }, control())).rejects.toThrow()
  })
})

test('an agent run may reach the model and what the operator lists, nothing that is not a host name', () => {
  expect(allowedHosts({})).toEqual(['api.anthropic.com:443'])
  expect(allowedHosts({ ANTHROPIC_BASE_URL: 'https://models.example.test:8443/v1', AGENT_ALLOWED_HOSTS: ' Registry.npmjs.org, registry.npmjs.org,pkg.test:444,' }))
    .toEqual(['models.example.test:8443', 'registry.npmjs.org:443', 'pkg.test:444'])
  for (const bad of ['*', 'https://x.test', 'x.test/y', '.test,*.test']) expect(() => allowedHosts({ AGENT_ALLOWED_HOSTS: bad })).toThrow('not a host name')
})
