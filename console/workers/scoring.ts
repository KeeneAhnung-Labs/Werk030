// scoring.ts — 25% sampling pipeline for completed runs (Phase 4.3)
// shortcut: sampling rate fixed at 25%; make configurable per org when scoring matures
import { eq } from 'drizzle-orm'
import { useDb } from '../server/db'
import { runScores } from '../server/db/schema'

export async function maybeSampleForScoring(runId: string, orgId: string): Promise<void> {
  if (Math.random() > 0.25) return

  const db = useDb()
  const existing = await db.select({ id: runScores.id }).from(runScores)
    .where(eq(runScores.runId, runId)).limit(1)
  if (existing.length > 0) return

  await db.insert(runScores).values({
    orgId, runId,
    label: 'acceptable',
    dimensions: { pending: true },
    notes: 'Auto-sampled — awaiting review',
  })
}
