// A crew agent's run from start to end: what it reads, and what becomes of its answer. Nothing it writes is published (AGENTS.md rule 3).
import type { Run, Task } from '../server/db/schema'
import type { Db } from '../server/db/index'
import { sendNotes } from '../server/utils/email'
import type { GitHubIo } from '../server/utils/github-token'
import { saveDrafts, saveFailure } from '../server/utils/launch-review'
import { proposeCards } from '../server/utils/propose-cards'
import type { Summary } from '../shared/summary'
import type { RunControl, RunResult } from './adapter'
import { runCrew } from './crew'
import { readSummary, summaryNotes, weekFacts } from './summary'
import type { RunSource } from './workspace'

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Cards, or a question: never just a text to read (FBR-12). */
async function settleSpec(db: Db, run: Run, task: Task, source: RunSource, result: RunResult, io?: GitHubIo): Promise<RunResult> {
  const { summary, question } = await proposeCards(db, run, task, { ...source.card!, labels: source.card!.labels ?? [], repo: source.repo! }, result.draft!, io)
  return { ...result, exitState: `done: ${summary}`, draft: question, left: 'A person answers the question in their inbox' }
}

/** The drafts, or why there are none, go to the person who reviews them (FBR-30). */
async function runLaunch(db: Db, run: Run, task: Task, source: RunSource | null, stop: RunControl): Promise<RunResult> {
  try {
    const result = await runCrew(db, run, task, source, 'launch-agent', stop.signal)
    if (await stop.stopped()) return result
    const { text, notes } = await saveDrafts(db, run, result.draft!)
    sendNotes(notes)
    return { ...result, exitState: 'done: launch drafts', draft: text, left: 'Marketing reviews the drafts in the inbox' }
  } catch (err) {
    if (!(await stop.stopped())) sendNotes(await saveFailure(db, run, reason(err)))
    throw err
  }
}

/** The figures are worth reading even when the agent could not write about them. */
async function runSummary(db: Db, run: Run, task: Task, stop: RunControl, io?: GitHubIo): Promise<RunResult> {
  const facts = await weekFacts(db, run.orgId, io)
  let result: RunResult = { tokens: { input: 0, output: 0 }, cost: 0, exitState: 'done: summary' }
  let summary: Summary = { facts }
  try {
    const answer = await runCrew(db, run, task, null, 'summary-agent', stop.signal, JSON.stringify(facts))
    summary = { facts, ...readSummary(answer.draft!) }
    result = { ...answer, draft: undefined, exitState: 'done: summary' }
  } catch (err) {
    result.exitState = `error: ${reason(err)}`
  }
  if (await stop.stopped()) return result
  sendNotes(await summaryNotes(db, run, summary))
  return { ...result, summary }
}

export async function runCrewAgent(
  db: Db, run: Run, task: Task, source: RunSource | null, role: string, stop: RunControl, io?: GitHubIo,
): Promise<RunResult> {
  if (role === 'launch-agent') return runLaunch(db, run, task, source, stop)
  if (role === 'summary-agent') return runSummary(db, run, task, stop, io)
  const result = await runCrew(db, run, task, source, role, stop.signal)
  return role === 'spec-agent' && source?.card && !(await stop.stopped()) ? settleSpec(db, run, task, source, result, io) : result
}
