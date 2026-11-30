import { deleteCookie, getCookie, sendRedirect } from 'h3'
import { DEV_SESSION, SESSION_COOKIE, readSession, type SessionData } from '../utils/session'

export interface Session extends SessionData {
  // set per request by the org guard (middleware/org.ts)
  principalId: string
}

declare module 'h3' {
  interface H3EventContext { session?: Session }
}

const PUBLIC_PATHS = ['/api/auth/callback', '/api/auth/login', '/api/health', '/api/github/webhook']

export default defineEventHandler(async (event) => {
  const path = event.path ?? ''
  if (PUBLIC_PATHS.some(p => path.startsWith(p))) return

  const raw = getCookie(event, SESSION_COOKIE)
  const secret = process.env.SESSION_SECRET || useRuntimeConfig(event).sessionSecret
  const data = raw ? await readSession(raw, secret) : null

  if (data) {
    event.context.session = { ...data, principalId: '' }
    return
  }
  // Local development only (compiled out of production builds): act as a mock user without ZITADEL.
  if (import.meta.dev) {
    event.context.session = { ...DEV_SESSION, principalId: '' }
    return
  }
  if (raw) deleteCookie(event, SESSION_COOKIE)
  return sendRedirect(event, '/api/auth/login')
})
