// Append-only audit log (FNFR-38): this module only ever inserts.
import { activity } from '../db/schema'
import type { Db } from '../db'

export async function logActivity(db: Db, row: typeof activity.$inferInsert): Promise<void> {
  await db.insert(activity).values(row)
}
