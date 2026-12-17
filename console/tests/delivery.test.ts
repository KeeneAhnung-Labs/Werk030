// What the console reads from a pull request's text (FBR-22). The text comes from agents and people, so it is checked here.
import { describe, expect, test } from 'bun:test'
import { isDelivered, readDelivery, repoImage } from '../server/utils/delivery'

const shot = (repo = 'acme/app', name = 'after.png') => `https://github.com/${repo}/raw/3f9c2a1/docs/ui/${name}`
const BODY = `Closes #7, refs #9
> Refs #99 said the agent
<!-- factory:ac -->
- [x] 12 MB file shows the size message\\
  ↳ \`e2e/upload.spec.ts:14\` passes
- [ ] No new events after deploy
<!-- /factory:ac -->
- [x] not a criterion
| Desktop | <img src="${shot()}" width="480"> | ![b](${shot('acme/app', 'b.png')}) ${shot('evil/app')} |
**Preview:** https://preview.example/7
`

describe('reading a delivery', () => {
  test('cards, criteria with proof, screenshots and preview', () => {
    expect(readDelivery(BODY, 'Acme/app')).toEqual({
      issues: [7, 9],
      criteria: [{ text: '12 MB file shows the size message', done: true, proof: '`e2e/upload.spec.ts:14` passes' }, { text: 'No new events after deploy', done: false }],
      screenshots: [shot(), shot('acme/app', 'b.png')],
      previewUrl: 'https://preview.example/7',
    })
    expect(readDelivery('', 'acme/app')).toEqual({ issues: [], criteria: [], screenshots: [] })
    expect(readDelivery('Preview: javascript:alert(1)\nPreview: http://x.example', 'acme/app').previewUrl).toBeUndefined()
  })
  test('only images committed in this repository are read with the factory\'s access', () => {
    expect(repoImage(shot(), 'acme/app')).toEqual({ path: 'docs/ui/after.png', ref: '3f9c2a1' })
    for (const url of [shot('evil/app'), shot('acme/app', '../../../x.png'), shot('acme/app', 'secret.env'), shot('acme/app', 'x.svg'), `${shot()}?x=1`,
      'https://github.com/acme/app/raw/main/x.png', 'http://github.com/acme/app/raw/3f9c2a1/x.png']) expect(repoImage(url, 'acme/app')).toBeNull()
  })
  test('delivered: every criterion proved, or marked ready by someone', () => {
    const c = (done: boolean) => ({ text: 'x', done })
    expect([isDelivered(true, []), isDelivered(true, [c(true), c(false)]), isDelivered(true, [c(true)]), isDelivered(false, [])]).toEqual([false, false, true, true])
  })
})
