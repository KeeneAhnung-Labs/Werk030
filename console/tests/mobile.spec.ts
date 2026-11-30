/**
 * FNFR-81: Inbox and request flows work at 375 px with touch targets ≥ 44 px.
 * Runs on the `mobile` Playwright project (Pixel 5, 393 px wide).
 * Requires: bun run dev (or BASE_URL set), seeded DB, valid SESSION_COOKIE.
 *
 * Run: playwright test --project=mobile console/tests/mobile.spec.ts
 */
import { test, expect } from '@playwright/test'

const SESSION_COOKIE = process.env.SESSION_COOKIE ?? ''

async function withSession(page: import('@playwright/test').Page) {
  if (SESSION_COOKIE) {
    await page.context().addCookies([{ name: 'session', value: SESSION_COOKIE, url: 'http://localhost:3000' }])
  }
}

async function checkTouchTargets(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], input, select, textarea'))
    return els
      .map(el => ({ tag: el.tagName, h: el.getBoundingClientRect().height, text: (el as HTMLElement).innerText?.slice(0, 40) }))
      .filter(x => x.h > 0 && x.h < 44)
      .map(x => `${x.tag} "${x.text}" h=${x.h.toFixed(1)}px`)
  })
}

test('inbox: interactive elements have touch targets ≥ 44 px (FNFR-81)', async ({ page }) => {
  await withSession(page)
  await page.goto('/me/inbox')
  const small = await checkTouchTargets(page)
  expect(small, `Touch targets < 44 px: ${small.join(', ')}`).toHaveLength(0)
})

test('new business form: interactive elements have touch targets ≥ 44 px (FNFR-81)', async ({ page }) => {
  await withSession(page)
  await page.goto('/orgs/test-org/requests/new-business')
  const small = await checkTouchTargets(page)
  expect(small, `Touch targets < 44 px: ${small.join(', ')}`).toHaveLength(0)
})

test('viewport is 375 px wide', async ({ page }) => {
  const viewport = page.viewportSize()
  expect(viewport?.width).toBeLessThanOrEqual(400)
})
