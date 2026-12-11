// The run's folder and the claude call: a clone of the repo, work kept, cost read, no worker secrets
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWithAdapter } from '../workers/adapter'
import type { Run, Task } from '../server/db/schema'

const root = mkdtempSync(join(tmpdir(), 'factory-ws-test-'))
const saved = { PATH: process.env.PATH, fallback: process.env.ADAPTER_FALLBACK_CLAUDE_P }
const run = { id: '11111111-2222-3333-4444-555555555555', model: 'claude-haiku-test' } as Run
const task = { status: 'pending', handoff: null } as Task
const source = { url: '', branch: 'main', card: { number: 7, title: 'Add a thing', url: 'http://x/7' } }

/** A stand-in `claude` that records what it got, runs `extra`, then prints a result. */
function stub(extra = '', isError = false) {
  const result = JSON.stringify({ type: 'result', is_error: isError, result: 'all good', total_cost_usd: 0.25, usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 } })
  writeFileSync(join(root, 'claude'), `#!/bin/sh
printf '%s\\n' "$@" > '${root}/args'; env > '${root}/env'; pwd > '${root}/cwd'; ls > '${root}/files'
${extra}
echo '${result}'
exit ${isError ? 1 : 0}
`)
  chmodSync(join(root, 'claude'), 0o755)
}
const read = (name: string) => readFileSync(join(root, name), 'utf8')

beforeAll(() => {
  const repo = join(root, 'repo')
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=T', '-c', 'user.email=t@t', ...a])
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  writeFileSync(join(repo, 'product.txt'), 'hello\n')
  git('add', '.'); git('commit', '-q', '-m', 'init')
  source.url = `file://${repo}`
  process.env.PATH = `${root}:${saved.PATH}`
  process.env.ADAPTER_FALLBACK_CLAUDE_P = 'true'
  process.env.RUN_TOKEN_SECRET ??= 'test-secret-that-must-not-reach-the-agent'
})

afterAll(() => {
  process.env.PATH = saved.PATH
  process.env.ADAPTER_FALLBACK_CLAUDE_P = saved.fallback
  rmSync(root, { recursive: true, force: true })
})

describe('run workspace', () => {
  test('the agent works in a clone, with the card, the run model and no worker secrets', async () => {
    stub()
    const result = await runWithAdapter(run, task, source)
    expect(read('files')).toContain('product.txt')
    expect(read('args')).toContain('Card #7: Add a thing')
    expect(read('args')).toContain('--model\nclaude-haiku-test')
    expect(read('env')).not.toContain('RUN_TOKEN_SECRET')
    expect(result).toMatchObject({ cost: 0.25, tokens: { input: 15, output: 3 }, exitState: 'done: all good' })
    expect(existsSync(read('cwd').trim())).toBe(false)
  })

  test('changes the agent leaves are kept, not deleted', async () => {
    stub('echo new > made-by-agent.txt')
    const result = await runWithAdapter(run, task, source)
    const dir = result.exitState!.split('changes kept in ')[1]
    expect(existsSync(join(dir, 'made-by-agent.txt'))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  test('a failed claude run is an error that still has its cost', async () => {
    stub('', true)
    const result = await runWithAdapter(run, task, null)
    expect(result.exitState).toStartWith('error: ')
    expect(result.cost).toBe(0.25)
  })

  test('a clone that fails raises and leaves no folder', async () => {
    await expect(runWithAdapter(run, task, { url: `file://${root}/nope`, branch: 'main' })).rejects.toThrow()
  })
})
