// Slack poster: one thread per target, nothing posted twice (real DB, fake Slack)
import { test, expect, beforeAll, afterAll } from 'bun:test'
import { startTestEnv, noDocker, type TestEnv } from './helpers'
import { postActivityToSlack } from '../../workers/slack'
import { orgs, principals, activity } from '../../server/db/schema'

let env: TestEnv
beforeAll(async () => { if (!noDocker) env = await startTestEnv() }, 90_000)
afterAll(async () => { await env?.stop() })

test.skipIf(noDocker)('posts new activity once, threading rows of the same target', async () => {
  process.env.SLACK_BOT_TOKEN = 'xoxb-test'
  const [org] = await env.db.insert(orgs).values({ slug: 'slack-int', name: 'Slack Org', settings: { slackChannel: 'C42' } }).returning()
  const [bot] = await env.db.insert(principals).values({ orgId: org.id, kind: 'agent', name: 'Build Bot' }).returning()
  const task = crypto.randomUUID()
  for (const action of ['task.assigned', 'task.handoff'])
    await env.db.insert(activity).values({ orgId: org.id, actorId: bot.id, action, targetType: 'task', targetId: task })

  const sent: Record<string, unknown>[] = []
  const post = async (_t: string, body: Record<string, unknown>) => { sent.push(body); return { ok: true, ts: `100.${sent.length}` } }
  const db = env.db as unknown as Parameters<typeof postActivityToSlack>[0]
  await postActivityToSlack(db, post)
  await postActivityToSlack(db, post)

  expect(sent).toHaveLength(2)
  expect(sent[0]).toMatchObject({ channel: 'C42', thread_ts: undefined })
  expect(sent[1]).toMatchObject({ channel: 'C42', thread_ts: '100.1' })
  expect(String(sent[1].text)).toContain('*Build Bot* (agent) · task handoff')
}, 30_000)
