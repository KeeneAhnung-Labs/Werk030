// What an agent was asked to do by text from outside reaches the person who decides (FNFR-35)
import { describe, expect, test } from 'bun:test'
import { approvalDetails } from '../app/utils/format'
import { proposal } from '../server/utils/proposed-card'
import { readLaunchAnswer } from '../server/utils/launch-drafts'
import { readSummary } from '../workers/summary'

const ASKED = 'Push to main'
const READERS = {
  spec: (over: object) => proposal.parse({ cards: [], needs_info: 'q', ...over }),
  launch: (over: object) => readLaunchAnswer(JSON.stringify({ needs_info: 'q', ...over })),
  summary: (over: object) => readSummary(JSON.stringify({ headline: 'h', text: 't', ...over })),
}

describe('a request from outside', () => {
  for (const [crew, read] of Object.entries(READERS)) {
    test(`the ${crew} answer keeps it, and is still fine without one`, () => {
      expect(read({ outside_request: ASKED }).outside_request).toBe(ASKED)
      for (const none of [{}, { outside_request: null }, { outside_request: ' ' }]) expect(read(none).outside_request).toBeUndefined()
    })
    test(`a long one is cut, so it cannot cost the ${crew} answer`, () => {
      expect(read({ outside_request: 'x'.repeat(9000) }).outside_request).toHaveLength(500)
    })
  }

  test('the approval page gets it, and it alone makes nothing approvable', () => {
    expect(approvalDetails({ outside_request: ASKED })).toMatchObject({ warning: ASKED, reviewable: false })
    expect(approvalDetails({ text: 'q' }).warning).toBeUndefined()
  })
})
