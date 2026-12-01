// Short-lived JWT for one run — expires at run time-limit + 15 min (FNFR-33)
// shortcut: uses HMAC-SHA256 header.payload.sig without a full JWT lib; upgrade to jose if claims grow

import { createHmac, timingSafeEqual } from 'node:crypto'

const SECRET = () => {
  const s = process.env.RUN_TOKEN_SECRET
  if (!s) throw new Error('RUN_TOKEN_SECRET is required')
  return s
}

const b64url = (b: Buffer | string) =>
  (typeof b === 'string' ? Buffer.from(b) : b).toString('base64url')

const sign = (msg: string) =>
  createHmac('sha256', SECRET()).update(msg).digest('base64url')

export function issueRunToken(runId: string, agentId: string, ttlSeconds: number): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(JSON.stringify({ runId, agentId, exp: Math.floor(Date.now() / 1000) + ttlSeconds }))
  return `${header}.${payload}.${sign(`${header}.${payload}`)}`
}

export function verifyRunToken(token: string): { runId: string; agentId: string } | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [header, payload, sig] = parts
    const expected = Buffer.from(sign(`${header}.${payload}`), 'base64url')
    const actual = Buffer.from(sig, 'base64url')
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (claims.exp < Math.floor(Date.now() / 1000)) return null
    return { runId: claims.runId, agentId: claims.agentId }
  } catch {
    return null
  }
}
