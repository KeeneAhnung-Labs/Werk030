import { describe, expect, test } from 'bun:test'
import { APPROVAL_KINDS, NONE, approvalPath, errorMessage, isDegraded, timeAgo } from '../app/utils/format'

describe('console formatting', () => {
  test('a degraded response is a failure, a list is not', () => {
    expect(isDegraded({ _degraded: true })).toBe(true)
    expect(isDegraded([])).toBe(false)
    expect(isDegraded(null)).toBe(false)
  })

  test('business acceptance opens the screen that records "accepted"', () => {
    expect(approvalPath('a', { id: '1', kind: 'business-acceptance', taskId: 't' })).toBe('/orgs/a/tasks/t/acceptance')
    expect(approvalPath('a', { id: '1', kind: 'spec-approval', taskId: 't' })).toBe('/orgs/a/approvals/1')
    expect(Object.keys(APPROVAL_KINDS)).toHaveLength(4)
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
