// FNFR-12: webhook handler for GitHub→console sync (≤2 min lag)
import { createHmac, timingSafeEqual } from 'node:crypto'
import { useDb, type Db } from '../../db'
import { cards, repoLinks, approvalRequests, notifications, memberships, principals } from '../../db/schema'
import { eq, and, ne, sql } from 'drizzle-orm'
import { sendEmail } from '../../utils/email'

function verifySignature(body: string, sig: string | null): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET
  if (!secret || !sig) return false
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(body).digest('hex'))
  const actual = Buffer.from(sig)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** One launch review per PR and org, however often GitHub delivers the merge (FNFR-22). Returns who to email. */
async function requestLaunchReview(
  tx: Pick<Db, 'select' | 'insert' | 'execute'>, orgId: string, prUrl: string, title: string,
): Promise<string[]> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`launch-review:${orgId}:${prUrl}`}))`)
  const [existing] = await tx.select({ id: approvalRequests.id }).from(approvalRequests).where(and(
    eq(approvalRequests.orgId, orgId), eq(approvalRequests.kind, 'launch-review'),
    sql`${approvalRequests.payload}->>'pr_url' = ${prUrl}`,
  ))
  if (existing) return []
  // Find org's first marketing member as assignee
  const [mkt] = await tx.select({ principalId: memberships.principalId, email: principals.email })
    .from(memberships).innerJoin(principals, eq(principals.id, memberships.principalId))
    .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'marketing')))
  if (!mkt) return []
  // The requester stands for the merge. Never the reviewer: nobody can decide their own request.
  const [eng] = await tx.select({ id: principals.id }).from(principals)
    .where(and(eq(principals.orgId, orgId), eq(principals.kind, 'human'), ne(principals.id, mkt.principalId)))
  if (!eng) return []
  const [row] = await tx.insert(approvalRequests).values({
    orgId, kind: 'launch-review', requestedBy: eng.id, assigneeId: mkt.principalId,
    payload: { pr_url: prUrl, issue_title: title },
  }).returning()
  await tx.insert(notifications).values({ orgId, recipientId: mkt.principalId, kind: 'launch-review', refId: row!.id })
  return mkt.email ? [mkt.email] : []
}

export default defineEventHandler(async (event) => {
  const rawBody = await readRawBody(event) ?? ''
  const sig = getRequestHeader(event, 'x-hub-signature-256') ?? null
  if (!verifySignature(rawBody, sig)) throw createError({ status: 401, message: 'Invalid signature' })

  const ghEvent = getRequestHeader(event, 'x-github-event')
  if (ghEvent !== 'issues' && ghEvent !== 'pull_request') return { ok: true }

  let payload: { action: string; [k: string]: unknown }
  try { payload = JSON.parse(rawBody) } catch { return { ok: true } }
  if (!['opened', 'closed', 'edited', 'labeled', 'reopened'].includes(payload.action)) return { ok: true }

  const item = (payload.issue ?? payload.pull_request) as Record<string, unknown>
  const repoName = (payload.repository as Record<string, unknown>)?.full_name as string
  if (!item || !repoName) return { ok: true }

  const kind = payload.issue ? 'issue' : 'pr'
  const githubNumber = item.number as number
  const title = item.title as string
  const url = item.html_url as string
  const status = (item.state as string) ?? null
  const githubUpdatedAt = item.updated_at ? new Date(item.updated_at as string) : null

  // FBR-30: PR merged with release:customer-facing label → create launch-review approval
  const pr = payload.pull_request as { merged?: boolean; labels?: Array<{ name: string }> } | undefined
  const launch = payload.action === 'closed' && !!pr?.merged
    && !!pr.labels?.some((l) => l.name === 'release:customer-facing')

  const reviewers: string[] = []
  try {
    await useDb().transaction(async (tx) => {
      for (const link of await tx.select().from(repoLinks).where(eq(repoLinks.repo, repoName))) {
        await tx.insert(cards).values({
          orgId: link.orgId, repoLinkId: link.id,
          githubNumber, kind, status, title, url, githubUpdatedAt,
        }).onConflictDoUpdate({
          target: [cards.repoLinkId, cards.githubNumber, cards.kind],
          set: { status, title, url, githubUpdatedAt, syncedAt: new Date() },
          // A delivery sent again later must not undo newer news
          setWhere: sql`coalesce(excluded.github_updated_at >= ${cards.githubUpdatedAt}, true)`,
        })
        if (launch) reviewers.push(...await requestLaunchReview(tx, link.orgId, url, title))
      }
    })
  } catch (err) {
    // GitHub lists a 5xx as a failed delivery that can be sent again; a 200 would lose it without a trace
    console.error('[webhook] delivery not saved', err)
    throw createError({ statusCode: 500 })
  }

  for (const email of reviewers) {
    sendEmail(email, 'Review launch drafts', `A PR labelled release:customer-facing was merged.\n\nPR: ${url}\n\nOpen your inbox: /me/inbox`)
      .catch((e) => console.error('[webhook] launch email error', e))
  }
  return { ok: true }
})
