// PostgreSqlContainer moved to @testcontainers/postgresql in v10; use GenericContainer instead
import { GenericContainer, Wait } from 'testcontainers'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { join } from 'node:path'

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
      .withWaitStrategy(Wait.forLogMessage('database system is ready to accept connections', 2))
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
