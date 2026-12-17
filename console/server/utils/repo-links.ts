import { eq, isNull, lt, or } from 'drizzle-orm'
import { repoLinks, type RepoLink } from '../db/schema'
import type { Db } from '../db'

/** Repositories not read from GitHub since `before`, the never-read ones included. */
export const dueRepos = (db: Pick<Db, 'select'>, before: Date): Promise<RepoLink[]> =>
  db.select().from(repoLinks).where(or(isNull(repoLinks.syncedAt), lt(repoLinks.syncedAt, before)))

export async function markSynced(db: Pick<Db, 'update'>, id: string, syncedAt: Date): Promise<void> {
  await db.update(repoLinks).set({ syncedAt }).where(eq(repoLinks.id, id))
}
