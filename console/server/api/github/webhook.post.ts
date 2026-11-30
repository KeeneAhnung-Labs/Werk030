// FNFR-12: webhook handler for GitHub→console sync (≤2 min lag)
import { createHmac, timingSafeEqual } from 'node:crypto'
import { useDb } from '../../db'
import { cards, repoLinks, approvalRequests, notifications, memberships, principals } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import { sendEmail } from '../../utils/email'

function verifySignature(body: string, sig: string | null): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET
  if (!secret || !sig) return false
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(body).digest('hex'))
  const actual = Buffer.from(sig)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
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

  try {
    const db = useDb()
    const links = await db.select().from(repoLinks).where(eq(repoLinks.repo, repoName))
    for (const link of links) {
      await db.insert(cards).values({
        orgId: link.orgId, repoLinkId: link.id,
        githubNumber, kind, status, title, url, githubUpdatedAt,
      }).onConflictDoUpdate({
        target: [cards.repoLinkId, cards.githubNumber, cards.kind],
        set: { status, title, url, githubUpdatedAt, syncedAt: new Date() },
      })
    }
  } catch { /* fail open — webhook must return 200 */ }

  // FBR-30: PR merged with release:customer-facing label → create launch-review approval
  if (ghEvent === 'pull_request' && payload.action === 'closed') {
    const pr = payload.pull_request as Record<string, unknown>
    const merged = pr?.merged as boolean
    const labels = ((pr?.labels as Array<{ name: string }>) ?? []).map((l) => l.name)
    if (merged && labels.includes('release:customer-facing')) {
      try {
        const db = useDb()
        const links = await db.select().from(repoLinks).where(eq(repoLinks.repo, repoName))
        for (const link of links) {
          // Find org's first marketing member as assignee
          const [mkt] = await db.select({ principalId: memberships.principalId })
            .from(memberships).where(and(eq(memberships.orgId, link.orgId), eq(memberships.role, 'marketing')))
          if (!mkt) continue
          // Use first engineer as requester (the merge actor)
          const [eng] = await db.select({ id: principals.id }).from(principals)
            .where(and(eq(principals.orgId, link.orgId), eq(principals.kind, 'human')))
          if (!eng) continue
          const [row] = await db.insert(approvalRequests).values({
            orgId: link.orgId, kind: 'launch-review',
            requestedBy: eng.id, assigneeId: mkt.principalId,
            payload: { pr_url: pr.html_url, issue_title: title },
          }).returning()
          if (!row) continue
          await db.insert(notifications).values({
            orgId: link.orgId, recipientId: mkt.principalId, kind: 'launch-review', refId: row.id,
          })
          const [assignee] = await db.select({ email: principals.email }).from(principals).where(eq(principals.id, mkt.principalId))
          if (assignee?.email) {
            sendEmail(assignee.email, 'Revisar publicación', `Se fusionó un PR con etiqueta release:customer-facing.\n\nPR: ${pr.html_url as string}\n\nEntra a tu bandeja: /me/inbox`)
              .catch((e) => console.error('[webhook] launch email error', e))
          }
        }
      } catch { /* fail open */ }
    }
  }

  return { ok: true }
})
