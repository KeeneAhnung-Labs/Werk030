// An agent run: claude in a throwaway container over a clone of the repo, then a draft PR (FNFR-39).
// Spec, launch and marketing agents do not run here: see crew.ts.
import type { Summary } from '../shared/summary'
import type { Run, Task } from '../server/db/schema'
import { dropNestedRepos, prepareWorkspace, releaseWorkspace, type RunSource, type Workspace } from './workspace'
import { attemptId, runInSandbox } from './sandbox'
import { publishRun } from './publish'
import { fence } from './fence'

export interface RunResult {
  tokens: { input: number; output: number }
  cost: number
  exitState: string
  transcriptUrl?: string | null
  /** Text for a person to decide on: the task goes to `needs-you` with it. `left` says what the person does. */
  left?: string
  draft?: string
  /** The Friday summary, kept with the task. */
  summary?: Summary
}

export interface RunControl {
  /** Aborted when a person stops the run, or another worker has taken it over. */
  signal: AbortSignal
  /** Asked again right before anything is published. */
  stopped: () => Promise<boolean>
  publish?: typeof publishRun
}

export function buildPrompt(run: Run, task: Task, source: RunSource | null): string {
  const card = source?.card ? `Card #${source.card.number}\n` : ''
  const rules = source
    ? 'You are in a clone of the repository. Make the change here and run its checks. '
      + 'Do not commit or push: the factory commits your changes and opens a draft pull request.\n'
    : ''
  const { messages, ...notes } = (task.handoff ?? {}) as { messages?: unknown }
  return `Factory-Run: ${run.id}\n${card}${rules}\n${fence({
    'issue title': source?.card?.title,
    'issue address': source?.card?.url,
    'issue text': source?.card?.body,
    'task notes (JSON)': JSON.stringify(task.handoff ? notes : { status: task.status }),
    'messages from other agents (JSON)': messages ? JSON.stringify(messages) : null,
  })}`
}

/** `claude -p --output-format json`: one result object, or a message list that ends in one. */
export function readClaudeResult(stdout: string): RunResult & { report: string } {
  const parsed = JSON.parse(stdout)
  const result = Array.isArray(parsed) ? parsed.find((m) => m.type === 'result') : parsed
  if (result?.type !== 'result') throw new Error('claude returned no result object')
  const u = result.usage ?? {}
  const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
  const report = String(result.result ?? result.subtype ?? '')
  return {
    tokens: { input, output: u.output_tokens ?? 0 },
    cost: result.total_cost_usd ?? 0,
    exitState: `${result.is_error ? 'error' : 'done'}: ${report.slice(0, 200)}`,
    transcriptUrl: null,
    report,
  }
}

async function runClaude(run: Run, prompt: string, ws: Workspace, stop: AbortSignal) {
  // bypassPermissions: nobody is there to answer a prompt, and the container is the boundary
  const argv = ['claude', '-p', prompt, '--model', run.model, '--output-format', 'json', '--permission-mode', 'bypassPermissions']
  try {
    return readClaudeResult(await runInSandbox(attemptId(run), ws, argv, stop))
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { tokens: { input: 0, output: 0 }, cost: 0, exitState: `error: ${msg}`, transcriptUrl: null, report: '' }
  }
}

/** Publish what a successful run changed, then clear up. Never throws: the cost must still be recorded. */
async function settle(
  run: Run, source: RunSource | null, ws: Workspace, report: string, exitState: string, control: RunControl,
): Promise<{ exitState: string; note: string | null }> {
  try {
    await dropNestedRepos(ws)
    const wanted = source?.repo && exitState.startsWith('done') && !(await control.stopped())
    const url = wanted ? await (control.publish ?? publishRun)(ws, source, run, report) : null
    // releaseWorkspace runs git, so only after the nested repositories are gone
    const kept = await releaseWorkspace(ws, url !== null)
    return { exitState, note: url ? `draft PR ${url}` : kept && `changes kept in ${kept}` }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { exitState: `error: publish failed: ${msg}`, note: `changes kept in ${ws.dir}` }
  }
}

export async function runWithAdapter(run: Run, task: Task, source: RunSource | null, control: RunControl): Promise<RunResult> {
  const ws = await prepareWorkspace(run.id, source)
  const { report, ...result } = await runClaude(run, buildPrompt(run, task, source), ws, control.signal)
  const { exitState, note } = await settle(run, source, ws, report, result.exitState, control)
  return { ...result, exitState: note ? `${exitState} · ${note}` : exitState }
}
