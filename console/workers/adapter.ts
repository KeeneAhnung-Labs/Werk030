// Runs a task via @paperclipai/adapter-claude-local, falls back to claude -p (FNFR-39)
// For spec-agent / launch-agent runs, use dispatchToCrew (Phase 3).
import { createHmac } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Run, Task, Agent } from '../server/db/schema'
import { prepareWorkspace, releaseWorkspace, type RunSource } from './workspace'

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

// The agent reads repository content, so it gets no worker secret: only what the CLI needs
const AGENT_ENV = /^(PATH|HOME|USER|LOGNAME|SHELL|TERM|TMPDIR|LANG|LC_\w+|TZ|XDG_\w+|ANTHROPIC_\w+|CLAUDE_\w+|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/

function agentEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => AGENT_ENV.test(name)))
}

export function buildPrompt(run: Run, task: Task, source: RunSource | null): string {
  const card = source?.card ? `Card #${source.card.number}: ${source.card.title}\n${source.card.url}\n` : ''
  return `Factory-Run: ${run.id}\n${card}\n${JSON.stringify(task.handoff ?? { status: task.status })}`
}

/** `claude -p --output-format json`: one result object, or a message list that ends in one. */
export function readClaudeResult(stdout: string): RunResult {
  const parsed = JSON.parse(stdout)
  const result = Array.isArray(parsed) ? parsed.find((m) => m.type === 'result') : parsed
  if (result?.type !== 'result') throw new Error('claude returned no result object')
  const u = result.usage ?? {}
  const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
  const text = String(result.result ?? result.subtype ?? '').slice(0, 200)
  return {
    tokens: { input, output: u.output_tokens ?? 0 },
    cost: result.total_cost_usd ?? 0,
    exitState: `${result.is_error ? 'error' : 'done'}: ${text}`,
    transcriptUrl: null,
  }
}

async function runClaude(prompt: string, model: string, cwd: string): Promise<RunResult> {
  const child = execFileAsync('claude', ['-p', prompt, '--model', model, '--output-format', 'json'],
    { cwd, env: agentEnv(), timeout: 3600_000, maxBuffer: 20 * 1024 * 1024 })
  child.child.stdin?.end()
  try {
    return readClaudeResult((await child).stdout)
  } catch (err: unknown) {
    // A failed run exits non-zero but still reports what it spent
    const stdout = (err as { stdout?: string }).stdout
    if (stdout?.trim()) return readClaudeResult(stdout)
    throw err
  }
}

async function runAgent(run: Run, task: Task, source: RunSource | null, workdir: string): Promise<RunResult> {
  const prompt = buildPrompt(run, task, source)
  if (process.env.ADAPTER_FALLBACK_CLAUDE_P !== 'true') {
    try {
      return await runPaperclip(run, prompt, workdir)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      // If adapter not installed, fall through to claude -p
      if (!msg.includes('Cannot find module')) throw err
    }
  }
  return runClaude(prompt, run.model, workdir)
}

async function runPaperclip(run: Run, prompt: string, workdir: string): Promise<RunResult> {
  const { execute } = await import('@paperclipai/adapter-claude-local') as { execute: (ctx: unknown) => Promise<unknown> }
  const tokens = { input: 0, output: 0 }
  let cost = 0
  const result = await execute({
    task: prompt,
    workdir,
    model: run.model,
    runId: run.id,
    onUsage: (u: { input?: number; output?: number; cost?: number }) => {
      tokens.input += u.input ?? 0
      tokens.output += u.output ?? 0
      cost += u.cost ?? 0
    },
    onProgress: (_msg: string) => { /* logged via activity in the full impl */ },
  })
  const exitState = typeof result === 'object' && result !== null ? JSON.stringify((result as Record<string, unknown>).status ?? result) : String(result)
  return { tokens, cost, exitState, transcriptUrl: null }
}

export async function runWithAdapter(run: Run, task: Task, source: RunSource | null): Promise<RunResult> {
  const workspace = await prepareWorkspace(run.id, source)
  let result: RunResult | undefined
  let kept: string | null = null
  try {
    result = await runAgent(run, task, source, workspace.dir)
  } finally {
    kept = await releaseWorkspace(workspace)
  }
  return kept ? { ...result, exitState: `${result.exitState} · changes kept in ${kept}` } : result
}
