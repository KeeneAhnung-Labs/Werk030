import { describe, expect, test } from 'bun:test'
import { APPROVAL_KINDS, NONE, approvalPath, errorMessage, isDegraded, timeAgo, approvalDetails, pullRequestLink } from '../app/utils/format'

describe('console formatting', () => {
  test('a degraded response is a failure, a list is not', () => {
    expect(isDegraded({ _degraded: true })).toBe(true)
    expect(isDegraded([])).toBe(false)
    expect(isDegraded(null)).toBe(false)
  })

  test('business acceptance opens the screen that records "accepted"', () => {
    expect(approvalPath('a', { id: '1', kind: 'business-acceptance', taskId: 't' })).toBe('/orgs/a/tasks/t/acceptance')
    expect(approvalPath('a', { id: '1', kind: 'spec-approval', taskId: 't' })).toBe('/orgs/a/approvals/1')
    expect(Object.keys(APPROVAL_KINDS)).toHaveLength(5) // every kind in schema.ts
  })

  test('times read in both directions', () => {
    const now = Date.parse('2026-01-02T00:00:00Z')
    expect(timeAgo('2026-01-01T21:00:00Z', now)).toBe('3h ago')
    expect(timeAgo('2026-01-04T00:00:00Z', now)).toBe('in 2d')
    expect(timeAgo(null, now)).toBe(NONE)
    expect(errorMessage({ data: { message: 'Slug already taken' } })).toBe('Slug already taken')
    expect(errorMessage(new Error('x'))).toBe('Please try again.')
  })
})

describe('approvalDetails', () => {
  test('a merged-PR launch review shows its link and title', () => {
    const d = approvalDetails({ pr_url: 'https://github.com/o/r/pull/3', issue_title: 'Add export' })
    expect(d).toMatchObject({ prUrl: 'https://github.com/o/r/pull/3', title: 'Add export', reviewable: true })
  })
  test('nothing to show, or only an unsafe link, cannot be approved', () => {
    expect(approvalDetails({}).reviewable).toBe(false)
    expect(approvalDetails(null).reviewable).toBe(false)
    expect(approvalDetails({ pr_url: 'javascript:alert(1)' })).toMatchObject({ prUrl: undefined, reviewable: false })
  })
  test('an agent question shows its text, and a stopped thread says why', () => {
    expect(approvalDetails({ text: 'Which tax rate?', from: 'Builder' })).toMatchObject({ note: 'Which tax rate?', from: 'Builder', reviewable: true })
    expect(approvalDetails({ reason: 'thread-cap' }).note).toContain('message limit')
  })
  test('the pull request link is the last one in a run report', () => {
    const report = 'done: see https://github.com/o/r/pull/1 · draft PR https://github.com/o/r/pull/9'
    expect(pullRequestLink(report)).toBe('https://github.com/o/r/pull/9')
    expect(pullRequestLink('waiting: concurrency cap')).toBeUndefined()
    expect(pullRequestLink(null)).toBeUndefined()
  })
})
