// What the server under test is doing when a request to it gets no answer.
import { sql } from 'drizzle-orm'
import type { TestEnv } from './helpers'

const shell = (command: string): string => Bun.spawnSync(['sh', '-c', `{ ${command}; } 2>&1`]).stdout.toString().trim()

export async function serverState(env: TestEnv, port: number): Promise<string> {
  // a lock or a slow query shows here; an idle connection whose last query is the list means the database answered
  const activity = env.db.execute(sql`select state, wait_event_type, wait_event, round(extract(epoch from now() - query_start))::int as seconds, left(query, 80) as query
    from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`)
  const postgres = await Promise.race([activity.then(rows => JSON.stringify(rows), String), Bun.sleep(5000).then(() => 'no answer in 5 s')])
  return [
    `postgres: ${postgres}`,
    // a fresh connection: no answer here means the server's event loop is stuck or it stopped accepting
    `health: ${shell(`curl -s -m 5 -w ' %{http_code}' http://127.0.0.1:${port}/api/health || echo "curl exit $?"`)}`,
    `processes:\n${shell(`ps ax -o pid,stat,pcpu,time,command | grep '[s]erver/index.mjs'`)}`,
    // bytes left in Recv-Q or Send-Q show which side stopped reading
    `sockets:\n${shell(`if command -v ss >/dev/null; then ss -tanp | grep -E 'State|:${port}|"node"'; else lsof -nP -iTCP:${port}; fi | head -30`)}`,
  ].join('\n')
}
