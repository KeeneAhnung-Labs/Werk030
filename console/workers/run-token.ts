// Short-lived JWT for one run — expires at run time-limit + 15 min (FNFR-33)
import { signToken, verifyToken } from '../shared/token'

const SECRET = () => {
  const s = process.env.RUN_TOKEN_SECRET
  if (!s) throw new Error('RUN_TOKEN_SECRET is required')
  return s
}

export function issueRunToken(runId: string, agentId: string, ttlSeconds: number): string {
  return signToken({ runId, agentId }, SECRET(), ttlSeconds).token
}

export function verifyRunToken(token: string): { runId: string; agentId: string } | null {
  const claims = verifyToken<{ runId: string; agentId: string }>(token, SECRET())
  return claims ? { runId: claims.runId, agentId: claims.agentId } : null
}
