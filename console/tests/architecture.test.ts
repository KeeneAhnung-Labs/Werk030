// FNFR-71: no console module writes another module's tables. A ratchet, not a clean sheet:
// today's violations are listed in architecture/allowlist.json, a new one fails, and an entry that no
// longer matches a write fails too, so the list only shrinks as modules gain services.
// Cross-module reads are printed, never failed. Map: docs/03-DELIVERY-PLAN.md "Tables each module owns".
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import allowlist from './architecture/allowlist.json'
import { TABLE_OWNER } from './architecture/modules'
import { findReads, findWrites, listSourceFiles, moduleOf, parseSchema, read, ROOT } from './architecture/scan'

const tables = parseSchema(read('server/db/schema.ts'))
const files = await listSourceFiles()

/** `<file> <table>` for every write to a table the file's module does not own. */
function crossModuleWrites(file: string, src: string, owner: Record<string, string> = TABLE_OWNER): string[] {
  const module = moduleOf(file)
  return findWrites(src, tables).filter(t => owner[t] !== module).map(t => `${file} ${t}`)
}

/** The owner map as docs/03-DELIVERY-PLAN.md states it. */
function docsOwnerMap(): Record<string, string> {
  const doc = readFileSync(join(ROOT, '../docs/03-DELIVERY-PLAN.md'), 'utf8')
  const section = (doc.split('**Tables each module owns**')[1] ?? '').split('`console/tests/architecture.test.ts`')[0]!
  const out: Record<string, string> = {}
  for (const line of section.split('\n')) {
    const m = line.match(/^\| (\w+) \| ([A-Za-z, ]+) \|$/)
    if (!m || m[1] === 'Module') continue
    for (const t of m[2]!.split(',')) out[t.trim()] = m[1]!
  }
  return out
}

describe('module ownership map', () => {
  test('every schema table has exactly one owner and the map has no stale table', () => {
    expect(Object.keys(TABLE_OWNER).sort()).toEqual(Object.keys(tables).sort())
  })
  test('the map matches the one in docs/03-DELIVERY-PLAN.md', () => {
    expect(docsOwnerMap()).toEqual(TABLE_OWNER)
  })
  test('every source file under server/ and workers/ belongs to a module', () => {
    expect(files.filter(f => !moduleOf(f))).toEqual([])
  })
})

describe('FNFR-71 ratchet', () => {
  test('no new cross-module writes, and no stale allowlist entry', () => {
    const found = new Set(files.flatMap(f => crossModuleWrites(f, read(f))))
    const allowed = new Set(allowlist.map(e => `${e.file} ${e.table}`))
    const added = [...found].filter(k => !allowed.has(k))
    const stale = [...allowed].filter(k => !found.has(k))
    if (added.length) throw new Error(`cross-module writes not in the allowlist (call the owning module's service instead):\n  ${added.join('\n  ')}`)
    if (stale.length) throw new Error(`allowlist entries that no longer match a write (remove them):\n  ${stale.join('\n  ')}`)
  })
  test('every allowlist entry has a reason and appears once', () => {
    expect(allowlist.filter(e => !e.reason.trim())).toEqual([])
    const keys = allowlist.map(e => `${e.file} ${e.table}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
  test('cross-module reads are reported, not failed', () => {
    const reads = files.flatMap(f => findReads(read(f), tables).filter(t => TABLE_OWNER[t] !== moduleOf(f)).map(t => `${f} ${t}`))
    console.log(`cross-module reads: ${reads.length} (allowlisted writes: ${allowlist.length})`)
    expect(reads.length).toBeGreaterThanOrEqual(0)
  })
})

describe('the detector catches what it should', () => {
  const t = { activity: 'activity', tasks: 'tasks', dailySpend: 'daily_spend' }
  const owner = { activity: 'activity', tasks: 'work', dailySpend: 'budgets' }
  test('Drizzle writes, including inside a transaction', () => {
    expect(findWrites('await tx.insert(activity).values({})\nawait db.update(tasks).set({})', t)).toEqual(['activity', 'tasks'])
  })
  test('raw SQL writes, in any case', () => {
    expect(findWrites('db.execute(sql`INSERT INTO daily_spend (a) VALUES (1)`)', t)).toEqual(['dailySpend'])
    expect(findWrites('sql`update tasks set status = 1`', t)).toEqual(['tasks'])
    expect(findWrites('sql`DELETE FROM tasks`', t)).toEqual(['tasks'])
  })
  test('reads are not writes', () => {
    expect(findWrites('db.select().from(activity).innerJoin(tasks, x)', t)).toEqual([])
    expect(findReads('db.select().from(activity).innerJoin(tasks, x)', t)).toEqual(['activity', 'tasks'])
  })
  test('a planted cross-module write is reported, an own-module write is not', () => {
    expect(crossModuleWrites('workers/budget.ts', 'await db.insert(activity).values({})', owner)).toEqual(['workers/budget.ts activity'])
    expect(crossModuleWrites('workers/budget.ts', 'sql`INSERT INTO daily_spend (a) VALUES (1)`', owner)).toEqual([])
  })
  test('a file in shared may write nothing', () => {
    expect(crossModuleWrites('workers/index.ts', 'await db.update(tasks).set({})', owner)).toEqual(['workers/index.ts tasks'])
  })
})
