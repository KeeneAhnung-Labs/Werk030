// Sliding-window limiter keyed by principal (FADR-09 §4: 30 messages a minute by default).
// shortcut: in memory, per process. Move to Postgres or NATS before the console runs more than one instance.
export function createRateLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>()
  return {
    /** True when this hit is allowed and counted; false when `key` is over the limit. */
    allow(key: string): boolean {
      const t = now()
      const recent = (hits.get(key) ?? []).filter(h => t - h < windowMs)
      if (recent.length >= limit) { hits.set(key, recent); return false }
      recent.push(t)
      hits.set(key, recent)
      return true
    },
  }
}

export const messageLimiter = createRateLimiter(30, 60_000)
