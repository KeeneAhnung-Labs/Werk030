// One throwaway container per agent run. The agent sees its clone, the clone's history read-only
// and the model credential; nothing else of the worker. The repo's own hooks run in here too.
// shortcut: the network is open (the agent can send what it can read); add an egress proxy next.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Workspace } from './workspace'

const exec = promisify(execFile)
const RUN_SECONDS = 3600

export const SECRET_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']
const PASSED_ENV = [...SECRET_ENV, 'ANTHROPIC_BASE_URL', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']

export const containerName = (runId: string) => `factory-run-${runId}`

export function dockerArgs(runId: string, ws: Workspace, argv: string[]): string[] {
  return [
    // --pull=never: a missing image must not be fetched from a public registry by its name
    'run', '--rm', '--pull=never', '--name', containerName(runId),
    '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=1024',
    '--user', `${process.getuid!()}:${process.getgid!()}`, '-e', 'HOME=/tmp',
    // Names only: docker reads the values from its own environment, so they are not in argv
    ...PASSED_ENV.filter((name) => process.env[name]).flatMap((name) => ['-e', name]),
    // Same paths inside and out, so the clone's .git file resolves
    '-v', `${ws.dir}:${ws.dir}`, '-v', `${ws.gitDir}:${ws.gitDir}:ro`, '-w', ws.dir,
    // `timeout` also bounds a container whose worker has died; -k: an agent can ignore the first signal
    process.env.AGENT_IMAGE || 'factory-agent', 'timeout', '-k', '30', String(RUN_SECONDS), ...argv,
  ]
}

/** Run argv in the sandbox and return its stdout. Aborting `stop` kills the container. */
export async function runInSandbox(runId: string, ws: Workspace, argv: string[], stop: AbortSignal): Promise<string> {
  stop.throwIfAborted()
  const child = exec('docker', dockerArgs(runId, ws, argv), { timeout: (RUN_SECONDS + 120) * 1000, maxBuffer: 20 * 1024 * 1024 })
  child.child.stdin?.end()
  let killer: ReturnType<typeof setInterval> | undefined
  // Repeated: the first kill can land before the container exists
  const kill = () => { exec('docker', ['kill', containerName(runId)]).catch(() => {}) }
  const onStop = () => { kill(); killer = setInterval(kill, 1000) }
  stop.addEventListener('abort', onStop, { once: true })
  try {
    return (await child).stdout
  } catch (err: unknown) {
    const e = err as { code?: unknown; stdout?: string; stderr?: string }
    if (e.code === 'ENOENT') throw new Error('docker is not installed: agent runs need it')
    // A failed claude run exits non-zero but still reports what it spent
    if (e.stdout?.trim()) return e.stdout
    // Not err.message: it repeats the whole command line, prompt included
    throw new Error(`sandbox failed: ${(e.stderr ?? '').trim().slice(-300) || `exit ${String(e.code)}`}`)
  } finally {
    clearInterval(killer)
    stop.removeEventListener('abort', onStop)
  }
}
