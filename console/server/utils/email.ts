import { createTransport } from 'nodemailer'
import { notifications } from '../db/schema'
import type { Db } from '../db'

/** Notes that a person was told about something. */
export async function recordNotification(tx: Pick<Db, 'insert'>, row: typeof notifications.$inferInsert): Promise<void> {
  await tx.insert(notifications).values(row)
}

/** A mail needs a whole address: a path alone cannot be tapped. */
export const consoleUrl = (path: string) => `${(process.env.CONSOLE_URL || 'http://localhost:3000').replace(/\/+$/, '')}${path}`

export interface Note { to: string; subject: string; text: string }

/** After the commit: an email that fails must not undo what it is about. */
export function sendNotes(notes: Note[]): void {
  for (const n of notes) sendEmail(n.to, n.subject, n.text).catch((e) => console.error('[email] error', e))
}

// shortcut: uses nodemailer (add to package.json if not present); upgrade to dedicated service when volume > 1k/day
let _transport: ReturnType<typeof createTransport> | null = null
function transport() {
  if (!_transport) {
    const host = process.env.SMTP_HOST
    if (!host) return null
    _transport = createTransport({
      host,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: false,
    })
  }
  return _transport
}

export async function sendEmail(to: string, subject: string, body: string): Promise<void> {
  const t = transport()
  if (!t) { console.warn('[email] SMTP_HOST not set — skipping notification to', to); return }
  try {
    await t.sendMail({ from: process.env.SMTP_FROM ?? 'factory@localhost', to, subject, text: body })
  } catch (err) {
    // Never block HTTP response on email failure
    console.error('[email] send failed:', err)
  }
}
