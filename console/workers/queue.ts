// Queue processor: claim (admission included) → execute → finish (FNFR-21, FNFR-08, FNFR-06)
import { eq, and, or, sql, count, lt, asc } from 'drizzle-orm'
import { runs, tasks, agents } from '../server/db/schema'
import type { Run, Task } from '../server/db/schema'
import type { Db } from '../server/db/index'
import { issueRunToken } from './run-token'
import { runWithAdapter, type RunResult } from './adapter'
import { isCrewAgent, runCrew } from './crew'
import { killLost } from './sandbox'
import { sendNotes } from '../server/utils/email'
import { saveDrafts, saveFailure } from '../server/utils/launch-review'
import { proposeCards } from '../server/utils/propose-cards'
import type { GitHubIo } from '../server/utils/github-token'
import { repoFor, type RunSource } from './workspace'
import { checkBudget, recordBudgetSpend } from './budget'
import { publishRunStatus } from './nats-pub'
import { berlinName } from '../shared/nickname'

const RUN_TTL_SECONDS = 3600 + 15 * 60  // 1 h + 15 min buffer (FNFR-33)
const HEARTBEAT_MS = 3000
const SILENT_SECONDS = 60  // no heartbeat for this long: the worker is gone
const MAX_ATTEMPTS = 3
const SCAN_LIMIT = 50  // shortcut: only the 50 oldest queued runs are considered; page if a queue gets longer

/** This run, as long as no other worker has taken it over. */
const mine = (run: Run) => and(eq(runs.id, run.id), eq(runs.attempt, run.attempt))

/**
 * A worker that died leaves its run "running" and silent: queue it again (FNFR-21), up to MAX_ATTEMPTS.
 * Raising `attempt` shuts the old worker out, in case it was only cut off. Returns the runs as they were.
 */
async function recoverLostRuns(tx: Pick<Db, 'select' | 'update'>): Promise<Run[]> {
  const silent = sql<boolean>`coalesce(${runs.heartbeatAt}, ${runs.startedAt}) < now() - make_interval(secs => ${SILENT_SECONDS})`
  const overTime = lt(runs.startedAt, new Date(Date.now() - RUN_TTL_SECONDS * 1000))
  const lost = await tx.select({ run: runs, silent }).from(runs)
    .where(and(eq(runs.status, 'running'), or(silent, overTime))).for('update')
  for (const { run, silent: workerGone } of lost) {
    const again = workerGone && run.attempt < MAX_ATTEMPTS
    console.warn(`[queue] run ${run.id} attempt ${run.attempt}: ${workerGone ? 'its worker is gone' : 'over the time limit'}`)
    await tx.update(runs).set(again
      ? { status: 'queued', attempt: run.attempt + 1, startedAt: null, heartbeatAt: null, runToken: null, exitState: 'waiting: the worker stopped, trying again' }
      : {
          status: 'failed', finishedAt: sql`now()`, runToken: null,
          exitState: workerGone ? `error: the worker stopped during all ${MAX_ATTEMPTS} attempts` : 'error: over the time limit',
        }).where(eq(runs.id, run.id))
  }
  return lost.map((l) => l.run)
}

export async function claimNextRun(db: Db): Promise<Run | null> {
  let lost: Run[] = []
  // Admission and checkout share one lock, so two claims cannot both pass a cap (FNFR-08, FNFR-21)
  const run = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('factory.claim'))`)
    lost = await recoverLostRuns(tx)
    const waiting = await tx.select({ candidate: runs, assigneeId: tasks.assigneeId }).from(runs)
      .innerJoin(tasks, eq(tasks.id, runs.taskId))
      .where(eq(runs.status, 'queued')).orderBy(asc(runs.createdAt)).limit(SCAN_LIMIT)
    for (const { candidate, assigneeId } of waiting) {
      const stillQueued = and(eq(runs.id, candidate.id), eq(runs.status, 'queued'))
      // An agent works only on tasks assigned to it (FBR-54, FNFR-95), whatever queued the run
      if (assigneeId !== candidate.agentId) {
        await tx.update(runs).set({ status: 'cancelled', finishedAt: sql`now()`, exitState: 'not started: the task is not assigned to this agent' }).where(stillQueued)
        continue
      }
      const admission = await admissionCheck(tx, candidate)
      if (!admission.allowed) {
        await tx.update(runs).set({ exitState: `waiting: ${admission.reason}` }).where(stillQueued)
        continue
      }
      const [claimed] = await tx.update(runs)
        .set({ status: 'running', startedAt: sql`now()`, heartbeatAt: sql`now()`, exitState: null }).where(stillQueued).returning()
      if (claimed) return claimed
    }
    return null
  })
  await Promise.all(lost.map(killLost))
  if (run) publishRunStatus(run.orgId, run.id, 'running').catch(() => {})
  return run
}

/** May this queued run start now? Counts only the runs already running. */
export async function admissionCheck(
  db: Pick<Db, 'select'>,
  run: Run,
): Promise<{ allowed: boolean; reason?: string }> {
  // Cap: ≤4 total running, ≤2 opus running (FNFR-08)
  const [{ total }] = await db
    .select({ total: count() })
    .from(runs)
    .where(eq(runs.status, 'running'))
  if (Number(total) >= 4) return { allowed: false, reason: 'concurrency cap (4 runs)' }

  if (run.model.toLowerCase().includes('opus')) {
    const [{ opusCount }] = await db
      .select({ opusCount: count() })
      .from(runs)
      .where(and(eq(runs.status, 'running'), sql`lower(model) like '%opus%'`))
    if (Number(opusCount) >= 2) return { allowed: false, reason: 'opus cap (2 runs)' }
  }

  // Agent not paused (FBR-44)
  const [agent] = await db.select({ pausedAt: agents.pausedAt }).from(agents).where(eq(agents.id, run.agentId))
  if (agent?.pausedAt) return { allowed: false, reason: 'agent is paused' }

  // Budget check: hard-stop at 100%, warning at 80% (FNFR-51)
  const budgetStatus = await checkBudget(db, run.orgId, run.agentId)
  if (budgetStatus === 'hard-stop') return { allowed: false, reason: 'budget hard stop' }
  if (budgetStatus === 'warning') console.warn(`[queue] run ${run.id} budget warning (≥80%)`)

  return { allowed: true }
}

/** Keeps the run's heartbeat. Aborts `signal` once a person pressed Stop or another worker took the run over. */
function holdRun(db: Db, run: Run) {
  const controller = new AbortController()
  const stopped = async () => {
    const held = await db.update(runs).set({ heartbeatAt: sql`now()` })
      .where(and(mine(run), eq(runs.status, 'running'))).returning({ id: runs.id })
    return held.length === 0
  }
  const timer = setInterval(() => { stopped().then((s) => { if (s) controller.abort() }).catch(() => {}) }, HEARTBEAT_MS)
  return { signal: controller.signal, stopped, done: () => clearInterval(timer) }
}

/** The card's repository, with the public name of the person who answers for this run: who started it, else who hired the agent. */
export async function sourceFor(
  db: Db, run: Run, task: Task, accountable: string | null, io?: GitHubIo,
): Promise<RunSource | null> {
  const person = run.startedBy ?? accountable
  const source = await repoFor(db, task, io)
  return source && { ...source, person: person ? berlinName(person) : undefined }
}

/** The spec agent's answer to a request is cards, or a question: never just a text to read (FBR-12). */
async function settleSpec(db: Db, run: Run, task: Task, source: RunSource, result: RunResult, io?: GitHubIo): Promise<RunResult> {
  const { summary, question } = await proposeCards(db, run, task, { ...source.card!, labels: source.card!.labels ?? [], repo: source.repo! }, result.draft!, io)
  return { ...result, exitState: `done: ${summary}`, draft: question, left: 'A person answers the question in their inbox' }
}

/** The launch agent's answer goes to the person who reviews it. A run of it without a merged PR keeps its plain draft. */
async function settleLaunch(db: Db, run: Run, result: RunResult): Promise<RunResult> {
  const { text, notes } = await saveDrafts(db, run, result.draft!)
  sendNotes(notes)
  return { ...result, exitState: 'done: launch drafts', draft: text, left: 'Marketing reviews the drafts in the inbox' }
}

export async function executeRun(db: Db, run: Run, io?: GitHubIo): Promise<void> {
  const stop = holdRun(db, run)
  let role: string | undefined
  try {
    // Issue a short-lived run token (FNFR-33)
    const token = issueRunToken(run.id, run.agentId, RUN_TTL_SECONDS)
    await db.update(runs).set({ runToken: token }).where(mine(run))

    const [task] = await db.select().from(tasks).where(and(eq(tasks.id, run.taskId), eq(tasks.orgId, run.orgId)))
    if (!task) throw new Error('task not found')

    const [agent] = await db.select({ role: agents.agentRole, accountable: agents.accountableHumanId }).from(agents)
      .where(and(eq(agents.id, run.agentId), eq(agents.orgId, run.orgId)))
    if (!agent) throw new Error('agent not found')
    role = agent.role

    const source = await sourceFor(db, run, task, agent.accountable, io)
    let result = isCrewAgent(agent.role)
      ? await runCrew(db, run, task, source, agent.role, stop.signal)
      : await runWithAdapter(run, task, source, stop)
    if (agent.role === 'spec-agent' && source?.card && !(await stop.stopped())) result = await settleSpec(db, run, task, source, result, io)
    if (role === 'launch-agent' && !(await stop.stopped())) result = await settleLaunch(db, run, result)
    await finishRun(db, run, result)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    if (role === 'launch-agent' && !(await stop.stopped())) await saveFailure(db, run, msg).then(sendNotes).catch((e) => console.error('[launch]', e))
    await finishRun(db, run, { tokens: { input: 0, output: 0 }, cost: 0, exitState: `error: ${msg}`, transcriptUrl: null })
  } finally {
    stop.done()
  }
}

export async function finishRun(
  db: Db,
  run: Run,
  result: RunResult,
): Promise<void> {
  const outcome = result.exitState.startsWith('error') ? 'failed' : 'done'
  // A run stopped by a person stays stopped; its tokens and cost are still recorded
  const [saved] = await db.update(runs).set({
    status: sql`case when ${runs.status} = 'cancelled' then ${runs.status} else ${outcome} end`,
    inputTokens: result.tokens.input,
    outputTokens: result.tokens.output,
    costUsd: String(result.cost),
    exitState: sql`case when ${runs.status} = 'cancelled' then ${runs.exitState} else ${result.exitState} end`,
    transcriptUrl: result.transcriptUrl ?? null,
    finishedAt: sql`now()`,
    runToken: null,  // expire the token immediately (FNFR-33)
  }).where(mine(run)).returning({ status: runs.status })

  // Accumulate daily spend (FNFR-50)
  const today = new Date().toISOString().slice(0, 10)
  await db.execute(sql`
    INSERT INTO daily_spend (org_id, date, spend_usd)
    VALUES (${run.orgId}, ${today}, ${result.cost})
    ON CONFLICT (org_id, date) DO UPDATE
    SET spend_usd = daily_spend.spend_usd + EXCLUDED.spend_usd
  `)
  // Also accumulate against named budgets (FNFR-51)
  await recordBudgetSpend(db, run.orgId, run.agentId, result.cost)

  // Another worker has this run now: the money was spent, the rest is its to report
  if (!saved) return
  const status = saved.status

  // Update task status
  const draft = status === 'done' ? result.draft : undefined
  await db.update(tasks)
    .set({
      status: draft ? 'needs-you' : status === 'done' ? 'done' : 'pending',
      // Added to the request, not over it
      ...(draft && { handoff: sql`coalesce(${tasks.handoff}, '{}'::jsonb) || ${JSON.stringify({ evidence: draft, left: result.left ?? 'A person reviews the draft', nextActorRole: 'human' })}::jsonb` }),
      updatedAt: sql`now()`,
    })
    .where(eq(tasks.id, run.taskId))

  publishRunStatus(run.orgId, run.id, status, String(result.cost)).catch(() => {})
}
