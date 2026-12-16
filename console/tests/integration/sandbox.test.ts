// The container's walls, on real Docker. Any small image with sh and timeout stands in for the agent's.
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { noDocker } from './helpers'
import { attemptId, killLost, runInSandbox } from '../../workers/sandbox'
import { prepareWorkspace, type Workspace } from '../../workers/workspace'

const IMAGE = 'postgres:16-alpine'
const saved = { image: process.env.AGENT_IMAGE, key: process.env.ANTHROPIC_API_KEY, token: process.env.RUN_TOKEN_SECRET }
const outside = join(tmpdir(), `factory-outside-${process.pid}`)
const never = new AbortController().signal
let ws: Workspace

beforeAll(async () => {
  if (noDocker) return
  execFileSync('docker', ['pull', '-q', IMAGE])
  writeFileSync(outside, 'host-only\n')
  Object.assign(process.env, { AGENT_IMAGE: IMAGE, ANTHROPIC_API_KEY: 'sk-test-model-key', RUN_TOKEN_SECRET: 'worker-only-secret' })
  ws = await prepareWorkspace('sandbox-int', null)
}, 120_000)

afterAll(() => {
  for (const [name, value] of [['AGENT_IMAGE', saved.image], ['ANTHROPIC_API_KEY', saved.key], ['RUN_TOKEN_SECRET', saved.token]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value
  }
  rmSync(outside, { force: true })
  if (ws) rmSync(ws.root, { recursive: true, force: true })
})

describe.skipIf(noDocker)('agent sandbox (real Docker)', () => {
  test('can edit its clone; cannot read the worker, see its secrets or change the git dir', async () => {
    const script = [
      'echo edited > made.txt',
      `cat '${outside}' 2>/dev/null || echo no-host-file`,
      `echo x >> '${ws.gitDir}/config' 2>/dev/null || echo git-read-only`,
      'echo "worker=[$RUN_TOKEN_SECRET] model=[$ANTHROPIC_API_KEY] uid=$(id -u)"',
    ].join('; ')
    const out = await runInSandbox('walls', ws, ['sh', '-c', script], never)
    expect(out).toContain('no-host-file')
    expect(out).toContain('git-read-only')
    expect(out).toContain(`worker=[] model=[sk-test-model-key] uid=${process.getuid!()}`)
    expect(readFileSync(join(ws.dir, 'made.txt'), 'utf8')).toBe('edited\n')
    expect(existsSync(join(ws.gitDir, 'config'))).toBe(true)
  }, 60_000)

  test('Stop kills the container', async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 1500)
    const started = Date.now()
    await expect(runInSandbox('stopme', ws, ['sleep', '120'], stop.signal)).rejects.toThrow('sandbox failed')
    expect(Date.now() - started).toBeLessThan(20_000)
    expect(execFileSync('docker', ['ps', '-q', '--filter', 'name=factory-run-stopme']).toString()).toBe('')
  }, 60_000)

  test('clearing up after a lost attempt kills that container and not the next one', async () => {
    const run = { id: 'lost', attempt: 1 }
    const next = { id: 'lost', attempt: 2 }
    const stop = new AbortController()
    const lost = runInSandbox(attemptId(run), ws, ['sleep', '120'], never).catch((e: Error) => e.message)
    const alive = runInSandbox(attemptId(next), ws, ['sleep', '120'], stop.signal).catch(() => 'stopped')
    const names = () => execFileSync('docker', ['ps', '--format', '{{.Names}}', '--filter', 'name=factory-run-lost']).toString().trim().split('\n').sort()
    for (let i = 0; i < 50 && names().length < 2; i++) await Bun.sleep(200)
    await killLost(run)
    expect(await lost).toContain('sandbox failed')
    expect(names()).toEqual(['factory-run-lost-2'])
    stop.abort()
    expect(await alive).toBe('stopped')
  }, 60_000)

  test('a missing image is an error, not a download', async () => {
    process.env.AGENT_IMAGE = 'factory-agent-not-built'
    try {
      await expect(runInSandbox('noimage', ws, ['true'], never)).rejects.toThrow('factory-agent-not-built')
    } finally {
      process.env.AGENT_IMAGE = IMAGE
    }
  }, 60_000)
})
