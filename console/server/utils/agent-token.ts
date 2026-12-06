// Short-lived token for an agent principal acting from a person's own environment (FADR-09 §5, D7).
// Minted by the accountable person; never carries that person's rights (FNFR-39).
import { randomUUID } from 'node:crypto'
import { signToken, verifyToken } from '../../shared/token'

export const AGENT_TOKEN_TTL_SECONDS = 3600

export interface AgentClaims { typ: 'agent'; orgId: string; principalId: string; sessionId: string; exp: number }

// shortcut: falls back to RUN_TOKEN_SECRET so the spike needs no new env var; give it its own secret before production
const secret = () => {
  const s = process.env.AGENT_TOKEN_SECRET || process.env.RUN_TOKEN_SECRET
  if (!s) throw new Error('AGENT_TOKEN_SECRET or RUN_TOKEN_SECRET is required')
  return s
}

export function issueAgentToken(orgId: string, principalId: string, ttl = AGENT_TOKEN_TTL_SECONDS) {
  const sessionId = randomUUID()
  const { token, exp } = signToken({ typ: 'agent', orgId, principalId, sessionId }, secret(), ttl)
  return { token, exp, sessionId }
}

/** Claims of a valid agent token. A run token has no `typ`, so it never passes here. */
export function verifyAgentToken(token: string): AgentClaims | null {
  const claims = verifyToken<Omit<AgentClaims, 'exp'>>(token, secret())
  return claims?.typ === 'agent' ? claims as AgentClaims : null
}
