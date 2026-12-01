// Queue processor: claim → admission → execute → finish (FNFR-21, FNFR-08, FNFR-06)
import { eq, and, sql, count } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { runs, tasks, agents, dailySpend } from '../server/db/schema'
import type { Run } from '../server/db/schema'
import { issueRunToken } from './run-token'
import { runWithAdapter } from './adapter'
import { checkBudget, recordBudgetSpend } from './budget'
import { publishRunStatus } from './nats-pub'

const RUN_TTL_SECONDS = 3600 + 15 * 60  // 1 h + 15 min buffer (FNFR-33)

export async function claimNextRun(db: NodePgDatabase<Record<string, unknown>>): Promise<Run | null> {
  // Atomic checkout: FOR UPDATE SKIP LOCKED prevents double-claim (FNFR-21)
  const rows = await db.execute(sql`
    UPDATE runs SET status = 'running', started_at = now()
    WHERE id = (
      SELECT id FROM runs WHERE status = 'queued'
      ORDER BY created_at LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *
  `)
  const run = (rows.rows[0] as Run) ?? null
  if (run) publishRunStatus(run.orgId, run.id, 'running').catch(() => {})
  return run
}

export async function admissionCheck(
  db: NodePgDatabase<Record<string, unknown>>,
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

export async function executeRun(db: NodePgDatabase<Record<string, unknown>>, run: Run): Promise<void> {
  const admission = await admissionCheck(db, run)
  if (!admission.allowed) {
    await db.update(runs)
      .set({ status: 'cancelled', exitState: admission.reason, finishedAt: sql`now()` })
      .where(eq(runs.id, run.id))
    return
  }

  // Issue a short-lived run token (FNFR-33)
  const token = issueRunToken(run.id, run.agentId, RUN_TTL_SECONDS)
  await db.update(runs).set({ runToken: token }).where(eq(runs.id, run.id))

  const [task] = await db.select().from(tasks).where(eq(tasks.id, run.taskId))
  if (!task) {
    await db.update(runs).set({ status: 'failed', exitState: 'task not found', finishedAt: sql`now()` }).where(eq(runs.id, run.id))
    return
  }

  try {
    const result = await runWithAdapter(run, task)
    await finishRun(db, run, result)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    await finishRun(db, run, { tokens: { input: 0, output: 0 }, cost: 0, exitState: `error: ${msg}`, transcriptUrl: null })
  }
}

export async function finishRun(
  db: NodePgDatabase<Record<string, unknown>>,
  run: Run,
  result: { tokens: { input: number; output: number }; cost: number; exitState: string | null; transcriptUrl?: string | null },
): Promise<void> {
  const status = result.exitState?.startsWith('error') ? 'failed' : 'done'
  await db.update(runs).set({
    status,
    inputTokens: result.tokens.input,
    outputTokens: result.tokens.output,
    costUsd: String(result.cost),
    exitState: result.exitState,
    transcriptUrl: result.transcriptUrl ?? null,
    finishedAt: sql`now()`,
    runToken: null,  // expire the token immediately (FNFR-33)
  }).where(eq(runs.id, run.id))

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
  await db.update(tasks)
    .set({ status: status === 'done' ? 'done' : 'pending', updatedAt: sql`now()` })
    .where(eq(tasks.id, run.taskId))

  publishRunStatus(run.orgId, run.id, status, String(result.cost)).catch(() => {})
}
