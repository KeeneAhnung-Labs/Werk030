// Throwaway: seeds acme (boss, agents P and Q, task T assigned to Q), starts the built console, mints tokens through the real route.
import { writeFileSync } from 'node:fs'
import { createApp, createRouter, defineEventHandler, toWebHandler } from 'h3'
import { startTestEnv } from './tests/integration/helpers'
import { memberships, orgs, principals, tasks } from './server/db/schema'
import { writeSession } from './server/utils/session'

const SECRET = 's'.repeat(40), PORT = 3990, BASE = `http://localhost:${PORT}`
const OUT = process.argv[2]!
const env = await startTestEnv()
const [acme] = await env.db.insert(orgs).values([{ slug: 'acme', name: 'Acme' }]).returning()
const [boss] = await env.db.insert(principals).values({ orgId: acme!.id, kind: 'human', name: 'boss', zitadelId: 'boss' }).returning()
await env.db.insert(memberships).values({ principalId: boss!.id, orgId: acme!.id, role: 'owner' })
const bot = async (name: string, role: string) => {
  const [p] = await env.db.insert(principals).values({ orgId: acme!.id, kind: 'agent', name, agentRole: role as 'qa-agent', accountableHumanId: boss!.id }).returning()
  await env.db.insert(memberships).values({ principalId: p!.id, orgId: acme!.id, role: role as 'qa-agent' })
  return p!.id
}
const P = await bot('P', 'build-agent'), Q = await bot('Q', 'qa-agent')
const [T] = await env.db.insert(tasks).values({ orgId: acme!.id, assigneeId: Q } as typeof tasks.$inferInsert).returning()
const server = Bun.spawn(['node', '.output/server/index.mjs'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production', DATABASE_URL: env.pgUrl, SESSION_SECRET: SECRET, RUN_TOKEN_SECRET: SECRET, NATS_URL: env.natsUrl },
  stdout: 'ignore', stderr: 'inherit',
})
for (let i = 0; i < 100 && !(await fetch(`${BASE}/api/health`).then(r => r.ok, () => false)); i++) await Bun.sleep(200)
const app = createApp().use(createRouter().get('/', defineEventHandler(async (e) => {
  await writeSession(e, SECRET, { zitadelId: 'boss', email: 'boss@test.local', name: 'boss', expiresAt: Date.now() / 1000 + 3000 }); return 'ok'
})))
const cookie = (await toWebHandler(app)(new Request('http://localhost/'))).headers.getSetCookie().at(-1)!.split(';')[0]!
const mint = async (id: string) => (await (await fetch(`${BASE}/api/orgs/acme/agent-tokens`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ agentPrincipalId: id }) })).json()) as { token: string; exp: number }
writeFileSync(OUT, JSON.stringify({ base: BASE, org: 'acme', taskId: T!.id, P: { id: P, ...(await mint(P)) }, Q: { id: Q, ...(await mint(Q)) }, pg: env.pgUrl }))
console.log('READY')
process.on('SIGTERM', async () => { server.kill(); await env.stop(); process.exit(0) })
await new Promise(() => {})
