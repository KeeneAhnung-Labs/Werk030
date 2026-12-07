// Source scanning for the FNFR-71 architecture test. Pure functions plus one directory walk.
// Regex scanning, not a TypeScript parse: it sees `.insert(table)` and raw `insert into table`, which is
// how every write in console/server and console/workers is written today. A dynamic table name would slip through.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PATH_MODULE } from './modules'

/** console/ */
export const ROOT = join(import.meta.dir, '../..')

/** Drizzle export name -> SQL table name, read from schema.ts. */
export function parseSchema(src: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of src.matchAll(/export const (\w+) = pgTable\('([a-z_]+)'/g)) out[m[1]!] = m[2]!
  return out
}

/** Tables a source file writes: Drizzle `.insert(t)` / `.update(t)` / `.delete(t)` and raw SQL writes. */
export function findWrites(src: string, tables: Record<string, string>): string[] {
  const bySql = Object.fromEntries(Object.entries(tables).map(([exportName, sqlName]) => [sqlName, exportName]))
  const found = new Set<string>()
  for (const m of src.matchAll(/\.(?:insert|update|delete)\(\s*(\w+)/g)) if (m[1]! in tables) found.add(m[1]!)
  const raw = /\binsert\s+into\s+([a-z_]+)|\bupdate\s+([a-z_]+)\s+set\b|\bdelete\s+from\s+([a-z_]+)/gi
  for (const m of src.matchAll(raw)) {
    const table = bySql[(m[1] ?? m[2] ?? m[3])!.toLowerCase()]
    if (table) found.add(table)
  }
  return [...found].sort()
}

/** Tables a source file reads: `.from(t)` and joins. */
export function findReads(src: string, tables: Record<string, string>): string[] {
  const found = new Set<string>()
  for (const m of src.matchAll(/\.(?:from|innerJoin|leftJoin|rightJoin|fullJoin)\(\s*(\w+)/g)) if (m[1]! in tables) found.add(m[1]!)
  return [...found].sort()
}

/** The module a file belongs to, or undefined when no rule claims it. */
export function moduleOf(path: string): string | undefined {
  return PATH_MODULE.find(([prefix]) => path.startsWith(prefix))?.[1]
}

/** Every .ts file under server/ and workers/, as posix paths relative to console/. */
export async function listSourceFiles(): Promise<string[]> {
  const files: string[] = []
  for await (const f of new Bun.Glob('{server,workers}/**/*.ts').scan({ cwd: ROOT })) files.push(f)
  return files.sort()
}

export function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}
