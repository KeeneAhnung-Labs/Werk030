/**
 * FNFR-10: p95 server time < 300 ms for list/inbox views at 10k tasks per org.
 *
 * Usage:
 *   DATABASE_URL=postgres://... BASE_URL=http://localhost:3000 SESSION_COOKIE=... bun tests/perf-seed.ts
 *
 * What it does:
 *   1. Seeds a perf-test-org with 1 repo, 1 agent, 10 cards × 1000 tasks (10k total).
 *   2. Fires 100 GET /api/orgs/perf-test-org/tasks requests serially and reports p50/p95/p99.
 *   3. Exits 1 if p95 > 300 ms.
 *
 * shortcut: serial requests only; run autocannon/k6 for concurrent load testing.
 */
import postgres from 'postgres'

const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL) { console.error('DATABASE_URL required'); process.exit(1) }

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000'
const SESSION_COOKIE = process.env.SESSION_COOKIE ?? ''
const TASK_TARGET = 10_000
const SAMPLE_COUNT = 100

const sql = postgres(DATABASE_URL)

async function seed() {
  console.log('[perf-seed] seeding…')

  // Idempotent: delete existing perf org and re-create
  await sql`DELETE FROM orgs WHERE slug = 'perf-test-org'`

  const [org] = await sql`
    INSERT INTO orgs (slug, name, settings) VALUES ('perf-test-org', 'Perf Test Org', '{}')
    RETURNING id`
  const orgId = org.id

  // Principal (system actor for seeded data)
  const [principal] = await sql`
    INSERT INTO principals (org_id, kind, name, email)
    VALUES (${orgId}, 'human', 'Perf Tester', 'perf@test.local')
    RETURNING id`

  // Repo link (required for cards FK)
  const [repo] = await sql`
    INSERT INTO repo_links (org_id, repo, default_branch, github_installation_id)
    VALUES (${orgId}, 'perf/test-repo', 'main', 0)
    RETURNING id`

  // Agent
  const [agent] = await sql`
    INSERT INTO agents (org_id, name, agent_role, model)
    VALUES (${orgId}, 'build-agent', 'build-agent', 'claude-sonnet-4-6')
    RETURNING id`

  // 100 cards, 100 tasks each = 10k tasks
  const CARDS = 100
  const TASKS_PER_CARD = TASK_TARGET / CARDS

  for (let c = 0; c < CARDS; c++) {
    const [card] = await sql`
      INSERT INTO cards (org_id, repo_link_id, github_number, kind, title, url)
      VALUES (${orgId}, ${repo.id}, ${c + 1}, 'issue', ${`Perf card ${c}`}, ${'https://github.com/perf/test-repo/issues/' + (c + 1)})
      RETURNING id`

    const taskRows = Array.from({ length: TASKS_PER_CARD }, () => ({
      org_id: orgId,
      card_id: card.id,
      assignee_id: principal.id,
      status: 'pending',
    }))
    await sql`INSERT INTO tasks ${sql(taskRows)}`

    if ((c + 1) % 10 === 0) process.stdout.write(`\r[perf-seed] cards: ${c + 1}/${CARDS}`)
  }
  console.log('\n[perf-seed] seeded 10k tasks')
  return orgId
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.ceil((p / 100) * sorted.length) - 1
  return sorted[Math.max(0, idx)]
}

async function measure() {
  const url = `${BASE_URL}/api/orgs/perf-test-org/tasks`
  const headers: Record<string, string> = { 'Accept': 'application/json' }
  if (SESSION_COOKIE) headers['Cookie'] = `session=${SESSION_COOKIE}`

  const latencies: number[] = []
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const t0 = performance.now()
    const res = await fetch(url, { headers })
    latencies.push(performance.now() - t0)
    if (!res.ok && i === 0) console.warn(`[perf-seed] HTTP ${res.status} — ensure server is running and SESSION_COOKIE is set`)
  }

  latencies.sort((a, b) => a - b)
  const p50 = percentile(latencies, 50)
  const p95 = percentile(latencies, 95)
  const p99 = percentile(latencies, 99)

  console.log(`\n[perf-seed] ${SAMPLE_COUNT} requests to ${url}`)
  console.log(`  p50 : ${p50.toFixed(0)} ms`)
  console.log(`  p95 : ${p95.toFixed(0)} ms  (target < 300 ms, FNFR-10)`)
  console.log(`  p99 : ${p99.toFixed(0)} ms`)

  if (p95 > 300) {
    console.error(`[perf-seed] FAIL: p95 ${p95.toFixed(0)} ms > 300 ms`)
    process.exit(1)
  }
  console.log('[perf-seed] PASS')
}

await seed()
await measure()
await sql.end()
