// The week in figures, and an agent's text about them (FBR-42). The figures are ours: the agent never supplies one.
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { approvalRequests, cards, dailySpend, memberships, orgs, principals, repoLinks, tasks, type Run } from '../server/db/schema'
import type { Db } from '../server/db/index'
import { consoleUrl, type Note } from '../server/utils/email'
import { readDelivery } from '../server/utils/delivery'
import type { GitHubIo } from '../server/utils/github-token'
import { pullRequestTexts } from '../server/utils/repo-files'
import { OUTSIDE_REQUEST_MAIL, outsideRequest } from '../shared/outside-request'
import type { Summary, SummaryFacts } from '../shared/summary'
import { orgBudgets } from './budget'

const WEEK_MS = 7 * 86_400_000
const MOST = 50 // shortcut: the 50 newest shipped and the 50 longest blocked; page if a team passes that in a week

const days = (since: Date, now: Date) => Math.floor((now.getTime() - since.getTime()) / 86_400_000)

async function shipped(db: Db, orgId: string, since: Date, io?: GitHubIo): Promise<SummaryFacts['shipped']> {
  const rows = await db.select({ cardId: cards.id, number: cards.githubNumber, title: cards.title, url: cards.url, link: repoLinks }).from(cards)
    .innerJoin(repoLinks, eq(repoLinks.id, cards.repoLinkId))
    .where(and(eq(cards.orgId, orgId), eq(cards.kind, 'pr'), gte(cards.mergedAt, since))).orderBy(desc(cards.mergedAt)).limit(MOST)
  const pictures = new Map<string, number>()
  for (const link of new Map(rows.map((r) => [r.link.id, r.link])).values()) {
    const own = rows.filter((r) => r.link.id === link.id)
    // No pictures is better than no summary
    const texts = await pullRequestTexts(link, own.map((r) => r.number), io).catch((err) => { console.error('[summary] screenshots', err); return [] as string[] })
    texts.forEach((text, i) => pictures.set(own[i]!.cardId, readDelivery(text, link.repo).screenshots.length))
  }
  return rows.map(({ cardId, title, url }) => ({ cardId, title, url, screenshots: pictures.get(cardId) ?? 0 }))
}

const WAITS: Record<string, string> = {
  'spec-approval': 'A proposed card waits for approval', 'business-acceptance': 'A delivery waits for acceptance',
  'launch-review': 'Launch drafts wait for review', 'merge-human-gate': 'A merge waits for a person', 'agent-ask': 'An agent waits for an answer',
}

/** Work that waits for a person: open decisions, and tasks that stopped without one. */
async function blocked(db: Db, orgId: string, now: Date): Promise<SummaryFacts['blocked']> {
  const waiting = await db.select({ taskId: tasks.id, title: cards.title, url: cards.url, kind: approvalRequests.kind, payload: approvalRequests.payload, since: approvalRequests.createdAt })
    .from(approvalRequests).leftJoin(tasks, eq(tasks.id, approvalRequests.taskId)).leftJoin(cards, eq(cards.id, tasks.cardId))
    .where(and(eq(approvalRequests.orgId, orgId), eq(approvalRequests.status, 'pending'))).orderBy(approvalRequests.createdAt).limit(MOST)
  const stuck = await db.select({ id: tasks.id, title: cards.title, url: cards.url, handoff: tasks.handoff, since: tasks.updatedAt }).from(tasks)
    .leftJoin(cards, eq(cards.id, tasks.cardId)).where(and(eq(tasks.orgId, orgId), inArray(tasks.status, ['blocked', 'needs-you']))).orderBy(tasks.updatedAt).limit(MOST)
  const asked = new Set(waiting.map((w) => w.taskId))
  return [
    ...waiting.map((w) => ({
      title: w.title ?? (w.payload as { issue_title?: string } | null)?.issue_title ?? 'Without a card', url: w.url ?? undefined, why: WAITS[w.kind] ?? 'Waits for a decision', days: days(w.since, now),
    })),
    ...stuck.filter((t) => !asked.has(t.id)).map((t) => {
      const notes = (t.handoff ?? {}) as { description?: string; left?: string }
      return { title: t.title ?? notes.description?.split('\n')[0] ?? 'Task without a card', url: t.url ?? undefined, why: notes.left ?? 'Waits for a person', days: days(t.since, now) }
    }),
  ].sort((a, b) => b.days - a.days)
}

export async function weekFacts(db: Db, orgId: string, io?: GitHubIo, now = new Date()): Promise<SummaryFacts> {
  const since = new Date(now.getTime() - WEEK_MS)
  const from = since.toISOString().slice(0, 10)
  const [spent] = await db.select({ usd: sql<string>`coalesce(sum(${dailySpend.spendUsd}), 0)` }).from(dailySpend)
    .where(and(eq(dailySpend.orgId, orgId), gte(dailySpend.date, from)))
  return {
    from, to: now.toISOString().slice(0, 10), shipped: await shipped(db, orgId, since, io), blocked: await blocked(db, orgId, now),
    spentUsd: Number(spent!.usd), budgets: await orgBudgets(db, orgId),
  }
}

const answer = z.object({ headline: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(4000), outside_request: outsideRequest })

/** Same shape as crews/crews/summary.py, checked again here (FNFR-91). */
export function readSummary(raw: string): z.infer<typeof answer> {
  let json: unknown
  try { json = JSON.parse(raw) } catch { /* refused below */ }
  const parsed = answer.safeParse(json)
  if (!parsed.success) throw new Error('the summary agent\'s answer is not in the summary format')
  return parsed.data
}

const usd = (n: number) => `$${n.toFixed(2)}`

/** For the owner, the approver and the sponsor, who is a viewer in the console (BRD §4.1, FBR-05). */
export async function summaryNotes(db: Db, run: Run, { facts, headline, text, outside_request }: Summary): Promise<Note[]> {
  const people = await db.select({ email: principals.email, slug: orgs.slug }).from(memberships)
    .innerJoin(principals, eq(principals.id, memberships.principalId)).innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(eq(memberships.orgId, run.orgId), eq(principals.kind, 'human'), inArray(memberships.role, ['owner', 'approver', 'viewer'])))
  const body = [
    outside_request && OUTSIDE_REQUEST_MAIL, text, `Shipped: ${facts.shipped.length}. Blocked: ${facts.blocked.length}. Spent: ${usd(facts.spentUsd)}.`,
    ...facts.budgets.map((b) => `${b.period} budget: ${usd(b.spentUsd)} of ${usd(b.limitUsd)}.`),
  ].filter(Boolean).join('\n')
  return people.flatMap((p) => p.email ? [{ to: p.email, subject: `Friday summary: ${headline ?? `${facts.from} to ${facts.to}`}`, text: `${body}\n\nRead it all: ${consoleUrl(`/orgs/${p.slug}/summary`)}` }] : [])
}
