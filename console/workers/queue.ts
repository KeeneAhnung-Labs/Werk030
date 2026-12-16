// Queue processor: claim (admission included) → execute → finish (FNFR-21, FNFR-08, FNFR-06)
import { eq, and, sql, count, lt, asc } from 'drizzle-orm'
import { runs, tasks, agents } from '../server/db/schema'
import type { Run } from '../server/db/schema'
import type { Db } from '../server/db/index'
import { issueRunToken } from './run-token'
import { runWithAdapter, type RunResult } from './adapter'
import { isCrewAgent, runCrew } from './crew'
import { repoFor } from './workspace'
import { checkBudget, recordBudgetSpend } from './budget'
import { publishRunStatus } from './nats-pub'

const RUN_TTL_SECONDS = 3600 + 15 * 60  // 1 h + 15 min buffer (FNFR-33)
const STOP_POLL_MS = 3000
const SCAN_LIMIT = 50  // shortcut: only the 50 oldest queued runs are considered; page if a queue gets longer

export async function claimNextRun(db: Db): Promise<Run | null> {
  // Admission and checkout share one lock, so two claims cannot both pass a cap (FNFR-08, FNFR-21)
  const run = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('factory.claim'))`)
    // A worker that died leaves its run "running"; past the TTL it would hold a slot for ever
    await tx.update(runs)
      .set({ status: 'failed', exitState: 'error: the worker lost this run', finishedAt: sql`now()`, runToken: null })
      .where(and(eq(runs.status, 'running'), lt(runs.startedAt, new Date(Date.now() - RUN_TTL_SECONDS * 1000))))
    const waiting = await tx.select().from(runs)
      .where(eq(runs.status, 'queued')).orderBy(asc(runs.createdAt)).limit(SCAN_LIMIT)
    for (const candidate of waiting) {
      const admission = await admissionCheck(tx, candidate)
      const stillQueued = and(eq(runs.id, candidate.id), eq(runs.status, 'queued'))
      if (!admission.allowed) {
        await tx.update(runs).set({ exitState: `waiting: ${admission.reason}` }).where(stillQueued)
        continue
      }
      const [claimed] = await tx.update(runs)
        .set({ status: 'running', startedAt: sql`now()`, exitState: null }).where(stillQueued).returning()
      if (claimed) return claimed
    }
    return null
  })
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

/** Aborts `signal` once the run is no longer `running`: a person pressed Stop. */
function watchStop(db: Db, runId: string) {
  const controller = new AbortController()
  const stopped = async () => {
    const [row] = await db.select({ status: runs.status }).from(runs).where(eq(runs.id, runId))
    return row?.status !== 'running'
  }
  const timer = setInterval(() => { stopped().then((s) => { if (s) controller.abort() }).catch(() => {}) }, STOP_POLL_MS)
  return { signal: controller.signal, stopped, done: () => clearInterval(timer) }
}

export async function executeRun(db: Db, run: Run): Promise<void> {
  const stop = watchStop(db, run.id)
  try {
    // Issue a short-lived run token (FNFR-33)
    const token = issueRunToken(run.id, run.agentId, RUN_TTL_SECONDS)
    await db.update(runs).set({ runToken: token }).where(eq(runs.id, run.id))

    const [task] = await db.select().from(tasks).where(and(eq(tasks.id, run.taskId), eq(tasks.orgId, run.orgId)))
    if (!task) throw new Error('task not found')

    const [agent] = await db.select({ role: agents.agentRole }).from(agents)
      .where(and(eq(agents.id, run.agentId), eq(agents.orgId, run.orgId)))
    if (!agent) throw new Error('agent not found')

    const result = isCrewAgent(agent.role)
      ? await runCrew(db, run, task, agent.role, stop.signal)
      : await runWithAdapter(run, task, await repoFor(db, task), stop)
    await finishRun(db, run, result)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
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
  }).where(eq(runs.id, run.id)).returning({ status: runs.status })
  const status = saved?.status ?? outcome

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

  // Update task status
  const draft = status === 'done' ? result.draft : undefined
  await db.update(tasks)
    .set({
      status: draft ? 'needs-you' : status === 'done' ? 'done' : 'pending',
      // Added to the request, not over it
      ...(draft && { handoff: sql`coalesce(${tasks.handoff}, '{}'::jsonb) || ${JSON.stringify({ evidence: draft, left: 'A person reviews the draft', nextActorRole: 'human' })}::jsonb` }),
      updatedAt: sql`now()`,
    })
    .where(eq(tasks.id, run.taskId))

  publishRunStatus(run.orgId, run.id, status, String(result.cost)).catch(() => {})
}
