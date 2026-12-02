import { describe, expect, test } from 'bun:test'
import { DEFAULT_CHANNEL, channelFor, consolePath, formatActivity, type ActivityRow } from '../workers/slack'

const row = (over: Partial<ActivityRow> = {}): ActivityRow => ({
  id: 'a1', orgId: 'o1', orgSlug: 'shop', orgSettings: {}, actorName: 'Spec Bot', actorKind: 'agent',
  action: 'approval_requested', targetType: 'approval_request', targetId: 'r1',
  detail: { kind: 'spec-approval' }, evidenceUrl: null, createdAt: new Date(), ...over,
})

describe('slack activity messages', () => {
  test('names the actor, says what happened and links the console page', () => {
    expect(formatActivity(row(), 'https://f.test')).toBe(
      '*Spec Bot* (agent) · approval requested · spec-approval\n<https://f.test/orgs/shop/approvals/r1|open in console>')
  })

  test('escapes user text and links the GitHub issue', () => {
    const text = formatActivity(row({
      actorName: '<!channel>', actorKind: 'human', action: 'request.business.created', targetType: 'github_issue', targetId: null,
      detail: { repo: 'acme/shop', issueNumber: 7, reason: 'a & b' },
    }), 'https://f.test')
    expect(text).toContain('*&lt;!channel&gt;* · request business created')
    expect(text).toContain('> a &amp; b')
    expect(text).toContain('<https://github.com/acme/shop/issues/7|acme/shop#7>')
  })

  test('routes each target to its console page', () => {
    expect(consolePath({ orgSlug: 's', targetType: 'task', targetId: 't' })).toBe('/orgs/s/tasks/t')
    expect(consolePath({ orgSlug: 's', targetType: 'run', targetId: 'x' })).toBe('/orgs/s/runs')
    expect(consolePath({ orgSlug: 's', targetType: 'agent', targetId: 'x' })).toBe('/orgs/s')
  })

  test('an org can pick its own channel', () => {
    expect(channelFor({ slackChannel: 'C123' })).toBe('C123')
    expect(channelFor({})).toBe(process.env.SLACK_CHANNEL || DEFAULT_CHANNEL)
  })
})
