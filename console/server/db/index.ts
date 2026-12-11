import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

/** The driver in use. Typed once so a query written for another driver fails the type check. */
export type Db = PostgresJsDatabase<Record<string, unknown>>

// FADR-08 pending: using Drizzle+postgres-js; confirm matches marketplace-web before W2
let _db: ReturnType<typeof drizzle<typeof schema>> | null = null

export function useDb() {
  if (_db) return _db
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required')
  const client = postgres(url, { max: 10 })
  _db = drizzle(client, { schema })
  return _db
}
