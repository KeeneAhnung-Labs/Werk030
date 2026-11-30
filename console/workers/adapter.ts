// Runs a task via @paperclipai/adapter-claude-local, falls back to claude -p (FNFR-39)
// For spec-agent / launch-agent runs, use dispatchToCrew (Phase 3).
import { createHmac } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Run, Task, Agent } from '../server/db/schema'

const execFileAsync = promisify(execFile)

export interface RunResult {
  tokens: { input: number; output: number }
  cost: number
  exitState: string | null
  transcriptUrl?: string | null
}

const CREW_ROLES = new Set(['spec-agent', 'launch-agent', 'marketing-agent'])
const CREW_SUBJECTS: Record<string, string> = {
  'spec-agent': 'factory.crew.spec',
  'launch-agent': 'factory.crew.launch',
  'marketing-agent': 'factory.crew.marketing-content',
}

// shortcut: crew dispatch stub — NATS connection not yet wired from workers/index.ts;
// wire in Phase 3 integration step by passing nc from the workers process.
export async function dispatchToCrew(
  _nc: unknown,  // nats.NatsConnection — typed as unknown until nats types are imported here
  run: Run,
  task: Task,
  agent: Agent,
): Promise<RunResult> {
  const secret = process.env.CREWS_SERVICE_SECRET ?? ''
  const subject = CREW_SUBJECTS[agent.agentRole ?? ''] ?? 'factory.crew.spec'
  const ts = Math.floor(Date.now() / 1000)
  const taskPayload = { description: String((task.handoff as Record<string,unknown>)?.done ?? task.status), run_id: run.id }
  const canonical = JSON.stringify(taskPayload, Object.keys(taskPayload).sort())
  const sig = 'sha256=' + createHmac('sha256', secret).update(`${ts}:${run.id}:${canonical}`).digest('hex')
  const msg = JSON.stringify({ run_id: run.id, timestamp: ts, signature: sig, task: taskPayload })

  // shortcut: synchronous HTTP fallback until NATS nc is threaded through; replace with nc.publish when wired
  const crewsUrl = process.env.CREWS_URL ?? 'http://localhost:8001'
  try {
    const bodyWithSubject = JSON.stringify({ ...JSON.parse(msg), _subject: subject })
  const res = await fetch(`${crewsUrl}/run`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: bodyWithSubject, signal: AbortSignal.timeout(300_000),
    })
    const json = await res.json() as { output?: string; error?: string }
    if (json.error) return { tokens: { input: 0, output: 0 }, cost: 0, exitState: `crew error: ${json.error}` }
    return { tokens: { input: 0, output: 0 }, cost: 0, exitState: json.output ?? 'done', transcriptUrl: null }
  } catch (err: unknown) {
    const msg2 = err instanceof Error ? err.message : String(err)
    return { tokens: { input: 0, output: 0 }, cost: 0, exitState: `crew unreachable: ${msg2}` }
  }
}

export function isCrewAgent(agentRole: string | null | undefined): boolean {
  return CREW_ROLES.has(agentRole ?? '')
}

export async function runWithAdapter(run: Run, task: Task): Promise<RunResult> {
  const workdir = await mkdtemp(join(tmpdir(), `factory-run-${run.id}-`))
  try {
    // Initialise a bare worktree so the agent has a git context
    await execFileAsync('git', ['init', '-q'], { cwd: workdir })
    await execFileAsync('git', ['-c', 'user.email=agent@factory', '-c', 'user.name=Agent',
      'commit', '--allow-empty', '-m', `Factory-Run: ${run.id}`], { cwd: workdir })

    const tokens = { input: 0, output: 0 }
    let cost = 0
    let exitState: string | null = null

    if (process.env.ADAPTER_FALLBACK_CLAUDE_P !== 'true') {
      try {
        const { execute } = await import('@paperclipai/adapter-claude-local') as { execute: (ctx: unknown) => Promise<unknown> }
        const ctx = {
          task: `${task.status}\n\n${JSON.stringify(task.handoff ?? {})}`,
          workdir,
          model: run.model,
          runId: run.id,
          onUsage: (u: { input?: number; output?: number; cost?: number }) => {
            tokens.input += u.input ?? 0
            tokens.output += u.output ?? 0
            cost += u.cost ?? 0
          },
          onProgress: (_msg: string) => { /* logged via activity in the full impl */ },
        }
        const result = await execute(ctx)
        exitState = typeof result === 'object' && result !== null ? JSON.stringify((result as Record<string, unknown>).status ?? result) : String(result)
        return { tokens, cost, exitState, transcriptUrl: null }
      } catch (adapterErr: unknown) {
        const msg = adapterErr instanceof Error ? adapterErr.message : String(adapterErr)
        // If adapter not installed, fall through to claude -p
        if (!msg.includes('Cannot find module')) throw adapterErr
      }
    }

    // Fallback: claude -p directly (loses stream parsing/cost — shortcut: cost stays 0, upgrade when adapter is confirmed)
    const prompt = `Factory-Run: ${run.id}\nModel: ${run.model}\n\n${JSON.stringify(task.handoff ?? { status: task.status })}`
    const { stdout } = await execFileAsync('claude', ['-p', prompt], { cwd: workdir, timeout: 3600_000 })
    exitState = stdout.slice(0, 200) || 'done'
    return { tokens, cost, exitState, transcriptUrl: null }
  } finally {
    // Agent process exits after run; clean up worktree (FNFR-06)
    await rm(workdir, { recursive: true, force: true }).catch(() => null)
  }
}
