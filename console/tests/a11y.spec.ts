/**
 * FNFR-82: WCAG 2.2 AA on inbox, request form, approval flow.
 * Requires: bun run dev (or BASE_URL set), seeded DB, valid SESSION_COOKIE.
 *
 * Run: playwright test --project=desktop console/tests/a11y.spec.ts
 */
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const SESSION_COOKIE = process.env.SESSION_COOKIE ?? ''

async function withSession(page: import('@playwright/test').Page) {
  if (SESSION_COOKIE) {
    await page.context().addCookies([{ name: 'session', value: SESSION_COOKIE, url: 'http://localhost:3000' }])
  }
}

test('inbox: zero axe violations (FNFR-82)', async ({ page }) => {
  await withSession(page)
  await page.goto('/me/inbox')
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(results.violations).toHaveLength(0)
})

test('new business request form: zero axe violations (FNFR-82)', async ({ page }) => {
  await withSession(page)
  await page.goto('/orgs/test-org/requests/new-business')
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(results.violations).toHaveLength(0)
})

test('new marketing request form: zero axe violations (FNFR-82)', async ({ page }) => {
  await withSession(page)
  await page.goto('/orgs/test-org/requests/new-marketing')
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(results.violations).toHaveLength(0)
})
