// Spec, launch and marketing agents are crews: a signed HTTP call to the crews service (FNFR-34).
// What comes back is a draft for a person; nothing is published (AGENTS.md rule 3).
// shortcut: crews report no token use, so a crew run costs 0 and does not count against a budget.
import { createHmac } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { orgs, type Run, type Task } from '../server/db/schema'
import type { Db } from '../server/db/index'
import type { RunResult } from './adapter'
import type { RunSource } from './workspace'

const CREW_SUBJECTS: Record<string, string> = {
  'spec-agent': 'factory.crew.spec',
  'launch-agent': 'factory.crew.launch',
  'marketing-agent': 'factory.crew.marketing-content',
  'summary-agent': 'factory.crew.summary',
}

/** A marketing agent has two jobs; the routine that started the task says which. */
const subjectFor = (role: string, task: Task) =>
  (task.handoff as { routine?: string } | null)?.routine === 'marketing-seo' ? 'factory.crew.marketing-seo' : CREW_SUBJECTS[role]!

export const isCrewAgent = (role: string | null | undefined): boolean => Object.hasOwn(CREW_SUBJECTS, role ?? '')

/** Same bytes as crews/auth.py: sorted keys, no spaces, non-ASCII not escaped. Signed for one crew (the subject) only. */
export function signCrewTask(secret: string, ts: number, runId: string, subject: string, task: Record<string, string>): string {
  const canonical = JSON.stringify(task, Object.keys(task).sort())
  return 'sha256=' + createHmac('sha256', secret).update(`${ts}:${runId}:${subject}:${canonical}`).digest('hex')
}

async function crewTask(db: Db, run: Run, task: Task, source: RunSource | null, facts?: string): Promise<Record<string, string>> {
  const [org] = await db.select({ name: orgs.name, settings: orgs.settings }).from(orgs).where(eq(orgs.id, run.orgId))
  const card = source?.card
  const handoff = (task.handoff ?? {}) as {
    description?: string; done?: string; site_url?: string; evidence?: string
    answers?: Array<{ question: string; answer: string }>; messages?: Array<{ from: string; role: string; kind: string; text: string }>
  }
  const answers = (handoff.answers ?? []).map((a) => `Asked: ${a.question}\nA person answered: ${a.answer}`)
  // What it wrote last time, so "shorter" means something
  if (answers.length && handoff.evidence) answers.unshift(`Your last answer:\n${handoff.evidence}`)
  const mail = (handoff.messages ?? []).map((m) => `A message (${m.kind}) from ${m.role} ${m.from}:\n${m.text}`)
  const text = facts ?? [card && `${card.title}\n${card.url}`, card?.body, handoff.description ?? handoff.done, ...answers, ...mail].filter(Boolean).join('\n\n')
  if (!text) throw new Error('the task has no text for the crew')
  const { locale = 'en', brandVoice = '' } = (org?.settings ?? {}) as { locale?: string; brandVoice?: string }
  return { description: text, context: text, org_name: org?.name ?? '', locale, brand_voice: brandVoice, site_url: handoff.site_url ?? '', run_id: run.id }
}

/** `facts` replaces the task's own text. */
export async function runCrew(
  db: Db, run: Run, task: Task, source: RunSource | null, role: string, stop: AbortSignal, facts?: string,
): Promise<RunResult> {
  const secret = process.env.CREWS_SERVICE_SECRET
  if (!secret) throw new Error('CREWS_SERVICE_SECRET is required')
  const payload = await crewTask(db, run, task, source, facts)
  const subject = subjectFor(role, task)
  const timestamp = Math.floor(Date.now() / 1000)
  const res = await fetch(`${process.env.CREWS_URL ?? 'http://localhost:8001'}/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      run_id: run.id, timestamp, signature: signCrewTask(secret, timestamp, run.id, subject, payload),
      task: payload, _subject: subject,
    }),
    signal: AbortSignal.any([stop, AbortSignal.timeout(300_000)]),
  })
  if (!res.ok) throw new Error(`crews service answered ${res.status}`)
  const json = await res.json() as { output?: string; error?: string }
  if (json.error || !json.output) throw new Error(`crew failed: ${json.error ?? 'no output'}`)
  return { tokens: { input: 0, output: 0 }, cost: 0, exitState: `done: ${json.output.slice(0, 200)}`, transcriptUrl: null, draft: json.output }
}
