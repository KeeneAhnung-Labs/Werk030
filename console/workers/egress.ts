// What an agent run can reach (FNFR-105). Each run gets a Docker network with no way out and, on it, one small proxy
// that passes HTTPS to named hosts only. A network per run, so runs (of other orgs too) cannot reach each other.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const PORT = 3128

const networkName = (runId: string) => `factory-net-${runId}`
const proxyName = (runId: string) => `factory-egress-${runId}`

/** The model's host, plus what the operator lists in AGENT_ALLOWED_HOSTS. Always host:port. */
export function allowedHosts(env: Record<string, string | undefined> = process.env): string[] {
  const listed = (env.AGENT_ALLOWED_HOSTS ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  for (const host of listed) {
    if (!/^[a-z0-9][a-z0-9.-]*(:\d+)?$/.test(host)) throw new Error(`AGENT_ALLOWED_HOSTS: "${host}" is not a host name`)
  }
  const model = new URL(env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').host
  return [...new Set([model, ...listed])].map(h => (h.includes(':') ? h : `${h}:443`))
}

/** docker arguments that put a container behind the proxy. */
export function egressArgs(runId: string): string[] {
  const proxy = `http://${proxyName(runId)}:${PORT}`
  return [
    '--network', networkName(runId),
    ...['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].flatMap(name => ['-e', `${name}=${proxy}`]),
    ...['NO_PROXY', 'no_proxy'].flatMap(name => ['-e', `${name}=localhost,127.0.0.1`]),
    // Else claude also tries its telemetry and update hosts, which are refused here
    '-e', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1',
  ]
}

async function docker(...args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await exec('docker', args, { timeout: 30_000 })
    return stdout + stderr
  } catch (err: unknown) {
    const e = err as { code?: unknown; stderr?: string }
    if (e.code === 'ENOENT') throw new Error('docker is not installed: agent runs need it')
    throw new Error(`sandbox failed: ${(e.stderr ?? '').trim().slice(-300) || `docker ${args[0]}: ${String(e.code)}`}`)
  }
}

/** The run's network and proxy, ready to use. `seconds` bounds a proxy whose worker has died. */
export async function openEgress(runId: string, image: string, seconds: number): Promise<void> {
  const [network, proxy] = [networkName(runId), proxyName(runId)]
  // isolated: without it the network still has the host's own address on it, and with that the host's ports
  await docker('network', 'create', '--internal', '-o', 'com.docker.network.bridge.gateway_mode_ipv4=isolated', network)
  await docker(
    'create', '--rm', '--pull=never', '--name', proxy, '--network', network,
    '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=64', '--memory=128m', '--read-only', '--user', '65534:65534',
    '-e', `ALLOWED=${allowedHosts().join(',')}`,
    image, 'timeout', '-s', 'KILL', String(seconds),
    'node', '--input-type=module', '-e', readFileSync(join(import.meta.dir, 'egress-proxy.mjs'), 'utf8'),
  )
  await docker('network', 'connect', 'bridge', proxy)
  await docker('start', proxy)
  for (let i = 0; i < 50; i++) {
    if ((await docker('logs', proxy)).includes('ready')) return
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error('sandbox failed: the egress proxy did not start')
}

/** Remove the run's proxy and network. Never throws: the run's result matters more than what is left behind. */
export async function closeEgress(runId: string): Promise<void> {
  const log = await docker('logs', proxyName(runId)).catch(() => '')
  const refused = [...new Set(log.split('\n').filter(line => line.startsWith('refused ')))].slice(0, 20)
  if (refused.length) console.warn(`[egress] run ${runId}: ${refused.join(', ')}`)
  await docker('rm', '-f', proxyName(runId)).catch(() => {})
  // Repeated: docker can still be removing the run's own container from the network
  for (let i = 0; i < 5; i++) {
    const left = await docker('network', 'rm', networkName(runId)).then(() => '', (e: Error) => e.message)
    if (!left || left.includes('not found')) return
    if (i === 4) console.warn(`[egress] network of run ${runId} is still there: ${left}`)
    await new Promise(resolve => setTimeout(resolve, 500))
  }
}
