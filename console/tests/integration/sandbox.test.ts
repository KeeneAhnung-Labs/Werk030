// The container's walls, on real Docker. Any small image with sh, timeout and node stands in for the agent's.
import { test, expect, beforeAll, afterAll, describe } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { noDocker } from './helpers'
import { attemptId, killLost, runInSandbox } from '../../workers/sandbox'
import { prepareWorkspace, type Workspace } from '../../workers/workspace'

const IMAGE = 'node:22-alpine'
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

/** Containers and networks of a run that are still there. */
const left = (runId: string) => [['ps', '-a', '--format', '{{.Names}}'], ['network', 'ls', '--format', '{{.Name}}']]
  .flatMap(args => execFileSync('docker', [...args, '--filter', `name=${runId}`]).toString().split('\n')).filter(name => name.startsWith('factory-'))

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

  test('reaches named hosts through the proxy and nothing else (FNFR-105)', async () => {
    const answer = (text: string) => `require('node:http').createServer((q, s) => s.end('${text}')).listen(8000)`
    const site = execFileSync('docker', ['run', '-d', '--rm', IMAGE, 'node', '-e', answer('hello from the listed host')]).toString().trim()
    const onHost = Bun.serve({ port: 0, hostname: '0.0.0.0', fetch: () => new Response('host service') })
    try {
      const ip = execFileSync('docker', ['inspect', '-f', '{{.NetworkSettings.Networks.bridge.IPAddress}}', site]).toString().trim()
      const lan = Object.values(networkInterfaces()).flat().filter(a => a!.family === 'IPv4' && !a!.internal).map(a => a!.address)
      const direct = [`${ip}:8000`, '1.1.1.1:443', 'example.com:443', ...['host.docker.internal', ...lan].map(h => `${h}:${onHost.port}`)]
      const script = `
        const net = require('node:net'), http = require('node:http')
        const direct = t => new Promise(done => {
          const s = net.connect({ host: t.split(':')[0], port: +t.split(':')[1], timeout: 3000 }, () => done('REACHED'))
          s.on('timeout', () => { s.destroy(); done('blocked') }).on('error', e => done(e.code === 'ECONNREFUSED' ? 'REACHED' : 'blocked')) // refused: somebody answered
        })
        const proxy = new URL(process.env.HTTPS_PROXY)
        const tunnel = t => new Promise(done => http.request({ host: proxy.hostname, port: proxy.port, method: 'CONNECT', path: t })
          .on('connect', (res, s) => {
            if (res.statusCode !== 200) return done(res.statusCode)
            s.on('data', d => done(String(d).split('\\r\\n\\r\\n')[1])).write('GET / HTTP/1.0\\r\\n\\r\\n')
          }).on('error', e => done(e.code)).end())
        const plain = u => new Promise(done => http.get({ host: proxy.hostname, port: proxy.port, path: u }, r => done(r.statusCode)))
        ;(async () => {
          const out = { direct: {}, tunnel: {} }
          for (const t of ${JSON.stringify(direct)}) { out.direct[t] = await direct(t); out.tunnel[t] = await tunnel(t) }
          // Nobody else is on this network. Without "isolated" docker puts the host itself on it, usually as .1
          const own = Object.values(require('node:os').networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal).address
          const { address } = await require('node:dns').promises.lookup(proxy.hostname)
          const others = [1, 2, 3, 4].map(n => own.replace(/\\d+$/, n)).filter(a => a !== own && a !== address)
          out.others = await Promise.all(others.map(a => direct(a + ':${onHost.port}')))
          out.plain = await plain('http://${ip}:8000/')
          console.log(JSON.stringify(out)); process.exit()
        })()`
      process.env.AGENT_ALLOWED_HOSTS = `${ip}:8000`
      const out = JSON.parse(await runInSandbox('net', ws, ['node', '-e', script], never))
      expect(out.direct).toEqual(Object.fromEntries(direct.map(t => [t, 'blocked'])))
      expect(out.tunnel).toEqual(Object.fromEntries(direct.map(t => [t, t === `${ip}:8000` ? 'hello from the listed host' : 403])))
      expect(out.others).toEqual(['blocked', 'blocked'])
      expect(out.plain).toBe(403)
    } finally {
      delete process.env.AGENT_ALLOWED_HOSTS
      onHost.stop(true)
      execFileSync('docker', ['rm', '-f', site])
    }
    expect(left('net')).toEqual([])
  }, 90_000)

  test('Stop kills the container', async () => {
    const stop = new AbortController()
    const up = () => execFileSync('docker', ['ps', '-q', '--filter', 'name=factory-run-stopme']).toString()
    const run = runInSandbox('stopme', ws, ['sleep', '120'], stop.signal).catch((e: Error) => e.message)
    for (let i = 0; i < 100 && !up(); i++) await Bun.sleep(200)
    expect(up()).not.toBe('')
    const stopped = Date.now()
    stop.abort()
    expect(await run).toContain('sandbox failed')
    expect(Date.now() - stopped).toBeLessThan(20_000)
    expect(up()).toBe('')
    expect(left('stopme')).toEqual([])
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
    expect(left('lost-1')).toEqual([])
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
