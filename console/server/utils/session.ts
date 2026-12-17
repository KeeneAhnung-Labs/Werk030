import { unsealSession, updateSession, type H3Event } from 'h3'

export interface SessionData {
  zitadelId: string
  email: string
  name: string
  expiresAt: number
}

export const SESSION_COOKIE = 'session'
const MAX_AGE = 60 * 60 * 8

/** The page a signed-out person asked for, kept in a cookie while they sign in. Only our own pages: anything else is /orgs. */
export const RETURN_COOKIE = 'after_login'
export const returnPage = (path: string | undefined) => (path && /^\/(orgs|me)\/[\w/-]+$/.test(path) ? path : '/orgs')

// Sealed (encrypted + signed) so a client can neither read nor forge it. Fails closed without a secret.
function sessionConfig(secret: string) {
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters')
  return {
    name: SESSION_COOKIE,
    password: secret,
    maxAge: MAX_AGE,
    cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' },
  }
}

export async function writeSession(event: H3Event, secret: string, data: SessionData): Promise<void> {
  await updateSession(event, sessionConfig(secret), data)
}

export async function readSession(sealed: string, secret: string): Promise<SessionData | null> {
  const config = sessionConfig(secret)
  try {
    // unsealSession ignores its event argument; WebSocket peers have none
    const data = (await unsealSession({} as H3Event, config, sealed)).data as SessionData | undefined
    return data?.zitadelId && data.expiresAt > Date.now() / 1000 ? data : null
  } catch {
    return null
  }
}

export const DEV_SESSION: SessionData = {
  zitadelId: 'dev-zitadel-id',
  email: 'dev@localhost',
  name: 'Dev User',
  expiresAt: Number.MAX_SAFE_INTEGER,
}
