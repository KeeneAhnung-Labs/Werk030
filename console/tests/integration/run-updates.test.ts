// The runs page listens on a WebSocket. This needs the production build: the upgrade is a build flag,
// and the NATS address must come from the environment the server runs in, not the one it was built in.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { connect } from '@nats-io/transport-node'
import { memberships, orgs, principals } from '../../server/db/schema'
import { cookieFor, ENTRY, startConsole, startTestEnv, type TestEnv } from './helpers'
import { seedPeople } from './seed-people'

const PORT = 3992

describe.skipIf(!existsSync(ENTRY))('live run updates', () => {
  let env: TestEnv
  let server: { kill: () => void }
  let orgId = ''
  beforeAll(async () => {
    env = await startTestEnv()
    orgId = (await seedPeople(env)).orgId
    server = await startConsole(env, PORT)
  }, 120_000)
  afterAll(async () => { server?.kill(); await env?.stop() })

  const open = (headers: Record<string, string>) => new WebSocket(`ws://localhost:${PORT}/_ws/runs?orgSlug=acme`, { headers } as unknown as string[])
  const within = <T>(ms: number, what: string, p: Promise<T>) => Promise.race([p, Bun.sleep(ms).then(() => { throw new Error(`no ${what}`) })])

  test('a member gets the status a worker publishes', async () => {
    const ws = open({ cookie: await cookieFor('lead') })
    const got = new Promise<string>((done) => { ws.onmessage = (e) => done(String(e.data)) })
    await within(5000, 'connection', new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('upgrade refused')) }))
    const nc = await connect({ servers: env.natsUrl })
    // the server subscribes after the socket opens, so publish until it arrives
    const timer = setInterval(() => nc.publish(`factory.run.status.${orgId}.r1`, '{"status":"done"}'), 100)
    try {
      expect(await within(5000, 'message', got)).toBe('{"status":"done"}')
    } finally {
      clearInterval(timer); ws.close(); await nc.close()
    }
  }, 20_000)

  test('a signed-in person from another org is closed and gets no status', async () => {
    const [other] = await env.db.insert(orgs).values({ slug: 'other', name: 'Other' }).returning()
    const [them] = await env.db.insert(principals).values({ orgId: other!.id, kind: 'human', name: 'Outsider', zitadelId: 'outsider', email: 'outsider@example.test' }).returning()
    await env.db.insert(memberships).values({ principalId: them!.id, orgId: other!.id, role: 'owner' })

    const ws = open({ cookie: await cookieFor('outsider') })
    const got: string[] = []
    ws.onmessage = (e) => got.push(String(e.data))
    const closed = new Promise<number>((done) => { ws.onclose = (e) => done(e.code) })
    const nc = await connect({ servers: env.natsUrl })
    const timer = setInterval(() => nc.publish(`factory.run.status.${orgId}.r1`, '{"status":"done"}'), 100)
    try {
      // two seconds of publishing, so a socket that was let in would have received something
      const [code] = await Promise.all([Promise.race([closed, Bun.sleep(5000)]), Bun.sleep(2000)])
      expect({ code, got }).toEqual({ code: 1008, got: [] })
    } finally {
      clearInterval(timer); ws.close(); await nc.close()
    }
  }, 20_000)

  test('someone without a session is closed', async () => {
    const ws = open({})
    const code = await within(5000, 'close', new Promise<number>((done) => { ws.onclose = (e) => done(e.code) }))
    expect(code).toBe(1008)
  }, 10_000)
})
