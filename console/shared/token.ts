// One signed-token core for run tokens (workers) and agent tokens (server). Format: header.payload.sig.
// shortcut: HMAC-SHA256 without a full JWT library; upgrade to jose if claims or algorithms grow
import { createHmac, timingSafeEqual } from 'node:crypto'

const b64url = (b: Buffer | string) => (typeof b === 'string' ? Buffer.from(b) : b).toString('base64url')
const mac = (secret: string, msg: string) => createHmac('sha256', secret).update(msg).digest('base64url')

/** Signs `claims` and adds `exp` (seconds since epoch) from `ttlSeconds`. */
export function signToken(claims: object, secret: string, ttlSeconds: number): { token: string; exp: number } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(JSON.stringify({ ...claims, exp }))
  return { token: `${header}.${payload}.${mac(secret, `${header}.${payload}`)}`, exp }
}

/** The claims, or null when the signature is wrong, the token is malformed or `exp` has passed. */
export function verifyToken<T extends object>(token: string, secret: string): (T & { exp: number }) | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [header, payload, sig] = parts as [string, string, string]
    const expected = Buffer.from(mac(secret, `${header}.${payload}`), 'base64url')
    const actual = Buffer.from(sig, 'base64url')
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as T & { exp: number }
    if (typeof claims.exp !== 'number' || claims.exp < Math.floor(Date.now() / 1000)) return null
    return claims
  } catch {
    return null
  }
}
