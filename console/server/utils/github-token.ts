// FNFR-33: short-lived installation tokens, scoped to org repos. Never a person's token.
// FNFR-39: all agent GitHub actions use the factory's GitHub App identity.

import { createSign } from 'node:crypto'

function appJwt(): string {
  const appId = process.env.GITHUB_APP_ID
  const key = process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!appId || !key) throw new Error('GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY are required')
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId })).toString('base64url')
  const data = `${header}.${payload}`
  const sig = createSign('RSA-SHA256').update(data).sign(key, 'base64url')
  return `${data}.${sig}`
}

export async function getInstallationToken(
  installationId: number,
  scope?: { repositories: string[]; permissions: Record<string, 'read' | 'write'> },
): Promise<string> {
  const jwt = appJwt()
  const res = await fetch(`https://api.github.com/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: scope ? JSON.stringify(scope) : undefined,
  })
  if (!res.ok) throw new Error(`GitHub App token exchange failed: ${res.status}`)
  const { token } = await res.json() as { token: string }
  return token
}

/** Everything that talks to GitHub takes this, so a test can stand in for GitHub. */
export interface GitHubIo {
  mint: typeof getInstallationToken
  fetch: (url: string, init: RequestInit) => Promise<Response>
}

export const GITHUB: GitHubIo = { mint: getInstallationToken, fetch: (url, init) => fetch(url, init) }
