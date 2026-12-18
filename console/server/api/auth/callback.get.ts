import { Issuer, type TokenSet } from 'openid-client'
import { deleteCookie, getCookie } from 'h3'
import { RETURN_COOKIE, returnPage, writeSession } from '../../utils/session'

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const issuer = await Issuer.discover(config.zitadelIssuer)
  const origin = getRequestURL(event).origin
  const client = new issuer.Client({
    client_id: config.zitadelClientId,
    ...(config.zitadelClientSecret
      ? { client_secret: config.zitadelClientSecret }
      : { token_endpoint_auth_method: 'none' }),
    redirect_uris: [`${origin}/api/auth/callback`],
    response_types: ['code'],
  })

  const codeVerifier = getCookie(event, 'pkce_verifier')
  const state = getCookie(event, 'oauth_state')
  const params = client.callbackParams(getRequestURL(event).toString())

  // If ZITADEL returned an error, show it instead of throwing (prevents redirect loops)
  if (params.error) {
    setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
    return `<!doctype html><html><body><h2>Auth error: ${escapeHtml(params.error)}</h2><p>${escapeHtml(params.error_description ?? '')}</p><a href="/api/auth/login">Try again</a></body></html>`
  }

  // State cookie missing means the login flow was not initiated by this server
  // (e.g. stale redirect, direct navigation). Send back to login for a clean flow.
  if (!state) return sendRedirect(event, '/api/auth/login')

  let tokens: TokenSet
  try {
    tokens = await client.callback(`${origin}/api/auth/callback`, params, {
      code_verifier: codeVerifier,
      state,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
    return `<!doctype html><html><body><h2>Callback failed</h2><pre>${escapeHtml(msg)}</pre><a href="/api/auth/login">Try again</a></body></html>`
  }
  const claims = tokens.claims()

  await writeSession(event, process.env.SESSION_SECRET || config.sessionSecret, {
    zitadelId: String(claims.sub),
    email: String(claims.email ?? ''),
    name: String(claims.name ?? ''),
    expiresAt: tokens.expires_at ?? 0,
  })
  const page = returnPage(getCookie(event, RETURN_COOKIE))
  deleteCookie(event, RETURN_COOKIE, { path: '/' })
  return sendRedirect(event, page)
})
