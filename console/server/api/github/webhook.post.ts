// FNFR-12: webhook handler for GitHub→console sync (≤2 min lag)
import { createHmac, timingSafeEqual } from 'node:crypto'
import { useDb } from '../../db'
import { repoLinks } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { ingest } from '../../utils/github-ingest'
import { sendNotes, type Note } from '../../utils/email'
import type { GitHubItem } from '../../utils/mirror'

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
  if (!['opened', 'closed', 'edited', 'labeled', 'unlabeled', 'reopened', 'ready_for_review', 'synchronize'].includes(payload.action)) return { ok: true }

  const pr = payload.pull_request as (GitHubItem & { merged_at?: string | null }) | undefined
  const item = (payload.issue ?? pr) as GitHubItem | undefined
  const repoName = (payload.repository as { full_name?: string } | undefined)?.full_name
  if (!item || !repoName) return { ok: true }

  const notes: Note[] = []
  try {
    await useDb().transaction(async (tx) => {
      for (const link of await tx.select().from(repoLinks).where(eq(repoLinks.repo, repoName))) {
        notes.push(...await ingest(tx, link, payload.issue ? 'issue' : 'pr', item, pr?.merged_at))
      }
    })
  } catch (err) {
    // GitHub lists a 5xx as a failed delivery that can be sent again; a 200 would lose it without a trace
    console.error('[webhook] delivery not saved', err)
    throw createError({ statusCode: 500 })
  }
  sendNotes(notes)
  return { ok: true }
})
