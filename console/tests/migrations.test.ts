// The drizzle-kit journal must match the migration files and schema.ts (docs/runbook/database-migrations.md).
import { expect, test } from 'bun:test'
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import * as schema from '../server/db/schema'
import journal from '../server/db/migrations/meta/_journal.json'

const dir = join(import.meta.dir, '../server/db/migrations')

test('the journal lists every migration file, in order', () => {
  expect(journal.entries.map(e => `${e.tag}.sql`)).toEqual(readdirSync(dir).filter(f => f.endsWith('.sql')).sort())
})

test('schema.ts has no change that lacks a migration', async () => {
  const latest = readdirSync(join(dir, 'meta')).filter(f => f.endsWith('_snapshot.json')).sort().at(-1)!
  const snapshot = await Bun.file(join(dir, 'meta', latest)).json()
  expect(await generateMigration(snapshot, generateDrizzleJson(schema))).toEqual([])
})
