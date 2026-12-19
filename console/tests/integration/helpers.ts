// PostgreSqlContainer moved to @testcontainers/postgresql in v10; use GenericContainer instead
import { GenericContainer, Wait } from 'testcontainers'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { join } from 'node:path'
import { createApp, createRouter, defineEventHandler, toWebHandler } from 'h3'
import { writeSession } from '../../server/utils/session'

/** The production build, where the dev mock login is compiled out. HTTP suites skip without it. */
export const ENTRY = process.env.CONSOLE_ENTRY ?? join(import.meta.dir, '../../.output/server/index.mjs')
export const SECRET = 's'.repeat(40)

export async function cookieFor(zitadelId: string, secret = SECRET): Promise<string> {
  const app = createApp().use(createRouter().get('/', defineEventHandler(async (e) => {
    await writeSession(e, secret, { zitadelId, email: `${zitadelId}@test.local`, name: zitadelId, expiresAt: Date.now() / 1000 + 600 })
    return 'ok'
  })))
  const res = await toWebHandler(app)(new Request('http://localhost/'))
  return res.headers.getSetCookie().at(-1)!.split(';')[0]!
}

export async function startConsole(env: TestEnv, port: number): Promise<{ kill: () => void }> {
  const server = Bun.spawn(['node', ENTRY], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production', DATABASE_URL: env.pgUrl, NATS_URL: env.natsUrl, SESSION_SECRET: SECRET, GITHUB_WEBHOOK_SECRET: SECRET },
    stdout: 'ignore', stderr: 'inherit',
  })
  for (let i = 0; i < 100; i++) {
    // read the body: an unread one leaves a pooled connection that the next test's request may reuse and wait on
    if (await fetch(`http://localhost:${port}/api/health`).then(async r => (await r.text(), r.ok), () => false)) return server
    await Bun.sleep(200)
  }
  server.kill()
  throw new Error('server did not start')
}

export interface TestEnv {
  db: ReturnType<typeof drizzle>
  natsUrl: string
  pgUrl: string
  stop: () => Promise<void>
}

const MIGRATIONS_DIR = join(import.meta.dir, '../../server/db/migrations')

// Hosted macOS CI runners have no Docker: FACTORY_NO_DOCKER=1 skips the suites that need testcontainers.
export const noDocker = process.env.FACTORY_NO_DOCKER === '1'

export async function startTestEnv(): Promise<TestEnv> {
  const [pg, nats] = await Promise.all([
    new GenericContainer('postgres:16-alpine')
      .withExposedPorts(5432)
      .withEnvironment({ POSTGRES_DB: 'test_factory', POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test' })
      // Asks Postgres instead of reading the log: the log wait hung for its full 60 s in CI. TCP, because the
      // server that runs during initdb only listens on the socket.
      .withHealthCheck({ test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'test', '-d', 'test_factory'], interval: 500, timeout: 3_000, retries: 240 })
      .withWaitStrategy(Wait.forHealthCheck())
      .withStartupTimeout(120_000)
      .start(),
    new GenericContainer('nats:2-alpine').withExposedPorts(4222).start(),
  ])

  const pgHost = pg.getHost()
  const pgPort = pg.getMappedPort(5432)
  const pgUrl = `postgresql://test:test@${pgHost}:${pgPort}/test_factory`
  const natsUrl = `nats://${nats.getHost()}:${nats.getMappedPort(4222)}`

  const sql = postgres(pgUrl, { onnotice: () => {} })
  await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_DIR })

  return {
    db: drizzle(sql),
    natsUrl,
    pgUrl,
    stop: async () => { await sql.end(); await pg.stop(); await nats.stop() },
  }
}
