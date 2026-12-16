// One throwaway container per agent run. The agent sees its clone, the clone's history read-only
// and the model credential; nothing else of the worker. The repo's own hooks run in here too.
// Its network is closed except for named hosts: see egress.ts.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Run } from '../server/db/schema'
import { closeEgress, egressArgs, openEgress } from './egress'
import type { Workspace } from './workspace'

const exec = promisify(execFile)
const RUN_SECONDS = 3600

export const SECRET_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']
const PASSED_ENV = [...SECRET_ENV, 'ANTHROPIC_BASE_URL']
const image = () => process.env.AGENT_IMAGE || 'factory-agent'

export const containerName = (runId: string) => `factory-run-${runId}`
/** Every attempt has its own container, so clearing up after a lost one cannot hit the next. */
export const attemptId = (run: Pick<Run, 'id' | 'attempt'>) => `${run.id}-${run.attempt}`

/** Kill a container whose worker is gone: it would go on working and spending. */
// shortcut: only on this machine; with workers on several, each must clear up its own at start
export async function killLost(run: Pick<Run, 'id' | 'attempt'>): Promise<void> {
  await exec('docker', ['kill', containerName(attemptId(run))], { timeout: 10_000 }).catch(() => {})
  await closeEgress(attemptId(run))
}

export function dockerArgs(runId: string, ws: Workspace, argv: string[]): string[] {
  return [
    // --pull=never: a missing image must not be fetched from a public registry by its name
    'run', '--rm', '--pull=never', '--name', containerName(runId),
    '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=1024', ...egressArgs(runId),
    '--user', `${process.getuid!()}:${process.getgid!()}`, '-e', 'HOME=/tmp',
    // Names only: docker reads the values from its own environment, so they are not in argv
    ...PASSED_ENV.filter((name) => process.env[name]).flatMap((name) => ['-e', name]),
    // Same paths inside and out, so the clone's .git file resolves
    '-v', `${ws.dir}:${ws.dir}`, '-v', `${ws.gitDir}:${ws.gitDir}:ro`, '-w', ws.dir,
    // `timeout` also bounds a container whose worker has died; -k: an agent can ignore the first signal
    image(), 'timeout', '-k', '30', String(RUN_SECONDS), ...argv,
  ]
}

/** Run argv in the sandbox and return its stdout. Aborting `stop` kills the container. */
export async function runInSandbox(runId: string, ws: Workspace, argv: string[], stop: AbortSignal): Promise<string> {
  stop.throwIfAborted()
  try {
    await openEgress(runId, image(), RUN_SECONDS + 120)
    stop.throwIfAborted()
    return await runContainer(runId, ws, argv, stop)
  } finally {
    await closeEgress(runId)
  }
}

async function runContainer(runId: string, ws: Workspace, argv: string[], stop: AbortSignal): Promise<string> {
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
