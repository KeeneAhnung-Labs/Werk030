import { Issuer, generators } from 'openid-client'
import { setCookie } from 'h3'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)

  // Guard: show a setup page instead of throwing when ZITADEL is not configured yet.
  if (!config.zitadelIssuer) {
    setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
    return `<!doctype html><html><head><title>${config.public.appName} — setup</title></head><body>
<h2>ZITADEL not configured</h2>
<p>Set <code>ZITADEL_ISSUER</code> and <code>ZITADEL_CLIENT_ID</code>
in <code>console/.env</code> then restart the server.</p>
<p>See <code>console/env.example</code> for the full list of required variables.</p>
</body></html>`
  }

  const issuer = await Issuer.discover(config.zitadelIssuer)
  const isProd = process.env.NODE_ENV === 'production'
  const client = new issuer.Client({
    client_id: config.zitadelClientId,
    ...(config.zitadelClientSecret
      ? { client_secret: config.zitadelClientSecret }
      : { token_endpoint_auth_method: 'none' }),
    redirect_uris: [`${getRequestURL(event).origin}/api/auth/callback`],
    response_types: ['code'],
  })

  // PKCE — required when no client_secret is set (public client)
  const codeVerifier = generators.codeVerifier()
  const codeChallenge = generators.codeChallenge(codeVerifier)
  const state = generators.state()

  setCookie(event, 'pkce_verifier', codeVerifier, { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: 300 })
  setCookie(event, 'oauth_state', state, { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: 300 })

  const url = client.authorizationUrl({
    scope: 'openid profile email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  })
  return sendRedirect(event, url)
})
