// The pages people decide on, in a real browser at phone size: touch targets (FNFR-81), WCAG 2.2 AA (FNFR-82), taps (FNFR-83), LCP (FNFR-14).
// Needs `bun run build` and `bunx playwright install chromium`. CI fails without them; on a laptop the suite is skipped.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { cookieFor, ENTRY, noDocker, startConsole, startTestEnv, type TestEnv } from './helpers'
import { seedPeople } from './seed-people'

const PORT = 3994
const BASE = `http://localhost:${PORT}`
const found = noDocker || !existsSync(ENTRY) ? null : await chromium.launch().catch(() => null)
const ready = !!process.env.CI || !!found

describe.skipIf(noDocker || !ready)('decision pages in a browser', () => {
  let env: TestEnv
  let server: { kill: () => void }
  let browser: Browser
  let phone: BrowserContext
  let seed: Awaited<ReturnType<typeof seedPeople>>

  async function context(width: number, height: number): Promise<BrowserContext> {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
    const [name, value] = (await cookieFor('lead')).split('=') as [string, string]
    await ctx.addCookies([{ name, value, url: BASE }])
    return ctx
  }
  async function open(path: string, ctx = phone): Promise<Page> {
    const page = await ctx.newPage()
    await page.goto(BASE + path, { waitUntil: 'networkidle' })
    return page
  }
  const pages = () => [
    '/me/inbox', '/orgs/acme', '/orgs/acme/summary', '/orgs/acme/requests/new-business', '/orgs/acme/requests/new-marketing',
    seed.cards.page, seed.acceptance.page, seed.launch.page, seed.question.page,
  ]

  beforeAll(async () => {
    env = await startTestEnv()
    seed = await seedPeople(env)
    server = await startConsole(env, PORT)
    browser = found ?? await chromium.launch()
    phone = await context(375, 812)
  }, 120_000)
  afterAll(async () => { await browser?.close(); server?.kill(); await env?.stop() })

  test('at 375 px nothing is cut off and every control is at least 44 px high', async () => {
    const bad: string[] = []
    for (const path of pages()) {
      const page = await open(path)
      bad.push(...(await page.evaluate(() => {
        const small = [...document.querySelectorAll<HTMLElement>('a, button, input, select, textarea, summary')].filter((el) => {
          const { width, height } = el.getBoundingClientRect()
          // Hidden, off screen until focused, or a link inside a sentence, which WCAG 2.5.8 leaves out
          return width > 1 && height > 1 && height < 43.5 && el.checkVisibility() && !el.closest('label') && !(el.tagName === 'A' && el.parentElement?.tagName === 'P' && el.parentElement.textContent!.trim() !== el.textContent!.trim())
        }).map((el) => `${el.tagName} "${(el.innerText || el.getAttribute('aria-label') || '').slice(0, 30)}" ${Math.round(el.getBoundingClientRect().height)} px`)
        const wide = document.documentElement.scrollWidth - innerWidth
        return wide > 0 ? [...small, `${wide} px too wide`] : small
      })).map((problem) => `${path}: ${problem}`))
      await page.close()
    }
    expect(bad).toEqual([])
  }, 60_000)

  test('no WCAG 2.2 AA violations, on a phone and on a desktop', async () => {
    const desktop = await context(1280, 900)
    const bad: string[] = []
    for (const ctx of [phone, desktop]) {
      for (const path of pages()) {
        const page = await open(path, ctx)
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
        bad.push(...violations.flatMap((v) => v.nodes.map((n) => `${path}: ${v.id} ${n.target.join(' ')}`)))
        await page.close()
      }
    }
    expect(bad).toEqual([])
  }, 120_000)

  test('every page of an org opens with its heading and without a script error', async () => {
    const bad: string[] = []
    for (const name of ['agents', 'approvals', 'budgets', 'cards', 'lessons', 'repos', 'requests', 'routines', 'runs', 'settings', 'tasks']) {
      const page = await phone.newPage()
      page.on('pageerror', (e) => bad.push(`${name}: ${e.message}`))
      await page.goto(`${BASE}/orgs/acme/${name}`, { waitUntil: 'networkidle' })
      if (!(await page.locator('h1').allInnerTexts()).join('').trim()) bad.push(`${name}: no heading`)
      if (await page.getByText(/could not (be )?load/i).count()) bad.push(`${name}: did not load`)
      await page.close()
    }
    expect(bad).toEqual([])
  }, 60_000)

  // The mail links to the page itself (approval-link.ts), so opening it is the first of the three taps
  test('a decision takes at most two taps after the one that opened it', async () => {
    const decide = async (path: string, taps: string[]) => {
      const page = await open(path)
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/decide'), { timeout: 10_000 })
      // What the server does with it needs GitHub and has its own tests (acceptance, launch, request-cards)
      await page.route('**/decide', (route) => route.fulfill({ json: { ok: true } }))
      for (const [i, name] of taps.entries()) {
        if (i === 1) await page.locator('textarea:visible').last().fill('Not this quarter')
        await page.getByRole('button', { name, exact: true }).click()
      }
      const body = (await sent).postDataJSON() as { decision: string }
      await page.close()
      return body.decision
    }
    expect(await decide(seed.cards.page, ['Approve'])).toBe('approved')
    expect(await decide(seed.cards.page, ['Reject', 'Reject'])).toBe('rejected')
    expect(await decide(seed.launch.page, ['Send back', 'Send back'])).toBe('sent-back')
    expect(await decide(seed.acceptance.page, ['Accept'])).toBe('accepted')
    expect(await decide(seed.acceptance.page, ['Send back', 'Send back'])).toBe('sent-back')
  }, 60_000)

  test('the inbox shows its main content within 2.5 s on a mid-range phone over 4G', async () => {
    const times: number[] = []
    for (let i = 0; i < 3; i++) {
      const ctx = await context(375, 812)
      const page = await ctx.newPage()
      const cdp = await ctx.newCDPSession(page)
      // Lighthouse's mobile numbers: 1.6 Mbit/s down, 150 ms round trip, a processor four times slower than a laptop
      // (two times on CI, whose runners are slower to begin with)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 128, uploadThroughput: 750 * 128 })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: process.env.CI ? 2 : 4 })
      await page.goto(`${BASE}/me/inbox`, { waitUntil: 'networkidle' })
      times.push(await page.evaluate(() => new Promise<number>((done) => {
        new PerformanceObserver((list) => done(list.getEntries().at(-1)!.startTime)).observe({ type: 'largest-contentful-paint', buffered: true })
      })))
      await ctx.close()
    }
    const median = times.sort((a, b) => a - b)[1]!
    console.log(`[speed] inbox LCP ${Math.round(median)} ms`)
    expect(median).toBeLessThan(2500)
  }, 90_000)
})
