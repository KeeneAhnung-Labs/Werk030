// Outbound Slack: post each new activity row to the org's channel, one thread per target.
// Outbound only — decisions stay in the console (docs/01-BRD.md §6 excludes inbound chat).
import { and, asc, eq, gt } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { activity, orgs, principals, slackThreads } from '../server/db/schema'

export type ActivityRow = {
  id: string
  orgId: string
  orgSlug: string
  orgSettings: unknown
  actorName: string | null
  actorKind: string | null
  action: string
  targetType: string | null
  targetId: string | null
  detail: unknown
  evidenceUrl: string | null
  createdAt: Date
}

type SlackResult = { ok: boolean, ts?: string, error?: string }
export type SlackPost = (token: string, body: Record<string, unknown>) => Promise<SlackResult>

export const DEFAULT_CHANNEL = '#software-factory'

// Slack mrkdwn treats &, < and > as control characters
export const slackEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function channelFor(orgSettings: unknown): string {
  const own = (orgSettings as { slackChannel?: unknown } | null)?.slackChannel
  return typeof own === 'string' && own ? own : (process.env.SLACK_CHANNEL || DEFAULT_CHANNEL)
}

export function consolePath(row: Pick<ActivityRow, 'orgSlug' | 'targetType' | 'targetId'>): string {
  const org = `/orgs/${row.orgSlug}`
  if (row.targetId && row.targetType === 'approval_request') return `${org}/approvals/${row.targetId}`
  if (row.targetId && row.targetType === 'task') return `${org}/tasks/${row.targetId}`
  if (row.targetType === 'run') return `${org}/runs`
  return org
}

export function formatActivity(row: ActivityRow, baseUrl: string): string {
  const d = (row.detail ?? {}) as Record<string, unknown>
  const who = `*${slackEscape(row.actorName ?? 'someone')}*${row.actorKind === 'agent' ? ' (agent)' : ''}`
  const what = row.action.replace(/[._]/g, ' ')
  const subject = [d.name, d.routine_name, d.kind, d.scope].find(v => typeof v === 'string') as string | undefined
  const parts = [`${who} · ${what}${subject ? ` · ${slackEscape(subject)}` : ''}`]
  if (typeof d.reason === 'string' && d.reason) parts.push(`> ${slackEscape(d.reason)}`)
  const links = [`<${baseUrl}${consolePath(row)}|open in console>`]
  if (typeof d.repo === 'string' && typeof d.issueNumber === 'number')
    links.push(`<https://github.com/${d.repo}/issues/${d.issueNumber}|${slackEscape(d.repo)}#${d.issueNumber}>`)
  if (row.evidenceUrl) links.push(`<${row.evidenceUrl}|evidence>`)
  parts.push(links.join(' · '))
  return parts.join('\n')
}

export const slackPost: SlackPost = async (token, body) => {
  const res = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  })
  if (res.status === 429) return { ok: false, error: 'ratelimited' }
  return await res.json() as SlackResult
}

// shortcut: cursor lives in memory, so rows written while workers are down are not posted
// (the activity table stays the record); persist a cursor if missed messages start to matter.
// The look-back catches rows from transactions that commit after a later row was read.
const LOOKBACK_MS = 5 * 60_000
const bootAt = Date.now()
const seen = new Map<string, number>()
let ticking = false // a slow tick must not overlap the next one, or rows post twice

export async function postActivityToSlack(
  db: NodePgDatabase<Record<string, unknown>>,
  post: SlackPost = slackPost,
  now = Date.now(),
): Promise<void> {
  const token = process.env.SLACK_BOT_TOKEN
  if (!token || ticking) return
  ticking = true
  try { await postNewRows(db, post, now, token) } finally { ticking = false }
}

async function postNewRows(db: NodePgDatabase<Record<string, unknown>>, post: SlackPost, now: number, token: string): Promise<void> {
  const baseUrl = (process.env.CONSOLE_URL ?? 'http://localhost:3000').replace(/\/$/, '')
  const since = new Date(Math.max(bootAt, now - LOOKBACK_MS))

  const rows: ActivityRow[] = await db.select({
    id: activity.id, orgId: activity.orgId, orgSlug: orgs.slug, orgSettings: orgs.settings,
    actorName: principals.name, actorKind: principals.kind,
    action: activity.action, targetType: activity.targetType, targetId: activity.targetId,
    detail: activity.detail, evidenceUrl: activity.evidenceUrl, createdAt: activity.createdAt,
  }).from(activity)
    .innerJoin(orgs, eq(orgs.id, activity.orgId))
    .leftJoin(principals, eq(principals.id, activity.actorId))
    .where(gt(activity.createdAt, since))
    .orderBy(asc(activity.createdAt))

  for (const row of rows) {
    if (seen.has(row.id)) continue
    const channel = channelFor(row.orgSettings)
    const [thread] = row.targetId
      ? await db.select().from(slackThreads).where(and(eq(slackThreads.orgId, row.orgId), eq(slackThreads.targetId, row.targetId)))
      : []
    let res: SlackResult
    try {
      res = await post(token, { channel: thread?.channel ?? channel, text: formatActivity(row, baseUrl), thread_ts: thread?.ts, unfurl_links: false })
    } catch (err) {
      console.warn('[slack] post failed, retrying next tick:', err instanceof Error ? err.message : err)
      break
    }
    if (res.error === 'ratelimited') break
    seen.set(row.id, row.createdAt.getTime())
    if (!res.ok) { console.warn(`[slack] ${row.action} not posted: ${res.error}`); continue }
    if (row.targetId && !thread && res.ts)
      await db.insert(slackThreads).values({ orgId: row.orgId, targetId: row.targetId, channel, ts: res.ts }).onConflictDoNothing()
  }

  for (const [id, at] of seen) if (at < now - 2 * LOOKBACK_MS) seen.delete(id)
}
