import { deleteCookie, getCookie, getHeader, sendRedirect, setCookie } from 'h3'
import { DEV_SESSION, RETURN_COOKIE, SESSION_COOKIE, readSession, returnPage, type SessionData } from '../utils/session'
import { isAgentPath } from '../utils/access'
import { verifyAgentToken, type AgentClaims } from '../utils/agent-token'

export interface Session extends SessionData {
  // set per request by the org guard (middleware/org.ts)
  principalId: string
}

declare module 'h3' {
  // `agent` is set only on /api/orgs/:slug/messages* from a verified agent token (FADR-09 §5)
  interface H3EventContext { session?: Session; agent?: AgentClaims }
}

const PUBLIC_PATHS = ['/api/auth/callback', '/api/auth/login', '/api/health', '/api/github/webhook']

export default defineEventHandler(async (event) => {
  const path = event.path ?? ''
  if (PUBLIC_PATHS.some(p => path.startsWith(p))) return

  // Agent bearer token: only on /api/orgs/:slug/messages*. An invalid token is a 401, never a fall-through to the
  // cookie or the dev session. Elsewhere the header is ignored.
  const bearer = /^Bearer (.+)$/i.exec(getHeader(event, 'authorization') ?? '')?.[1]
  if (bearer && isAgentPath(path)) {
    const claims = verifyAgentToken(bearer)
    if (!claims) throw createError({ statusCode: 401 })
    event.context.agent = claims
    return
  }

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
  // So a link in a mail still opens its decision after signing in (FNFR-83)
  const page = returnPage(path.split('?')[0])
  if (page !== '/orgs') setCookie(event, RETURN_COOKIE, page, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 600, path: '/' })
  return sendRedirect(event, '/api/auth/login')
})
