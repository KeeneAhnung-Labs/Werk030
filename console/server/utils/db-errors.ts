// Drizzle wraps the driver error: its message is the SQL, the Postgres code sits on `cause`.
export function isUniqueViolation(err: unknown): boolean {
  return (err as { cause?: { code?: string } } | null)?.cause?.code === '23505'
}
