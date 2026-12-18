// What a person sees while using the lists and dialogs: live updates, focus, loading feedback, phone width.
// Needs `bun run build` and `bunx playwright install chromium`, like browser.test.ts.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { connect } from '@nats-io/transport-node'
import { chromium, type Browser, type Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { agents, routines, runs, tasks } from '../../server/db/schema'
import { cookieFor, ENTRY, noDocker, startConsole, startTestEnv, type TestEnv } from './helpers'
import { seedPeople } from './seed-people'

const PORT = 3989
const BASE = `http://localhost:${PORT}`
const found = noDocker || !existsSync(ENTRY) ? null : await chromium.launch().catch(() => null)

describe.skipIf(noDocker || !(process.env.CI || found))('lists and dialogs in a browser', () => {
  let env: TestEnv
  let server: { kill: () => void }
  let browser: Browser
  let seed: Awaited<ReturnType<typeof seedPeople>>
  let running = ''

  async function open(path: string, { width = 1280, dark = false } = {}): Promise<Page> {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' })
    const [name, value] = (await cookieFor('lead')).split('=') as [string, string]
    await ctx.addCookies([{ name, value, url: BASE }])
    const page = await ctx.newPage()
    await page.goto(BASE + path, { waitUntil: 'networkidle' })
    return page
  }
  const focused = (page: Page) => page.evaluate(() => {
    const el = document.activeElement!
    return el === document.body ? 'body' : (el.getAttribute('aria-label') || el.textContent || '').trim()
  })
  const slowly = (page: Page, url: string, ms = 1500) => page.route(url, async (route) => { await Bun.sleep(ms); await route.continue() })

  beforeAll(async () => {
    env = await startTestEnv()
    seed = await seedPeople(env)
    const [agent] = await env.db.insert(agents).values({ orgId: seed.orgId, name: 'Builder', agentRole: 'build-agent', accountableHumanId: seed.meId }).returning()
    const [task] = await env.db.insert(tasks).values({ orgId: seed.orgId, cardId: seed.cardId }).returning()
    const run = { orgId: seed.orgId, taskId: task!.id, agentId: agent!.id, model: 'm' }
    const rows = await env.db.insert(runs).values([
      { ...run, status: 'running', startedAt: new Date() }, { ...run, status: 'queued' }, { ...run, status: 'done' }, { ...run, status: 'failed' },
    ]).returning()
    running = rows[0]!.id
    await env.db.insert(routines).values({ orgId: seed.orgId, name: 'Nightly', kind: 'cron', cronExpr: '0 2 * * *' })
    server = await startConsole(env, PORT)
    browser = found ?? await chromium.launch()
  }, 120_000)
  afterAll(async () => { await browser?.close(); server?.kill(); await env?.stop() }, 30_000)

  test('the success rate counts finished runs only', async () => {
    const res = await fetch(`${BASE}/api/orgs/acme/runs/stats`, { headers: { cookie: await cookieFor('lead') } })
    const body = await res.json() as { successRate: number; totals: { total: number; finished: number } }
    expect([body.successRate, body.totals.finished, body.totals.total]).toEqual([50, 2, 4])
  })

  test('every waiting row has the same primary edge', async () => {
    const page = await open('/me/inbox')
    const colours = await page.locator('main li').evaluateAll(rows => rows.map(row => getComputedStyle(row).borderLeftColor))
    const primary = await page.locator('main li span.text-primary').first().evaluate(el => getComputedStyle(el).color)
    expect(colours.length).toBeGreaterThan(1)
    expect(new Set(colours)).toEqual(new Set([primary]))
  }, 20_000)

  test('an action keeps the list and the focus while it reloads', async () => {
    const page = await open('/orgs/acme/agents')
    await page.route('**/pause', route => route.fulfill({ json: { ok: true } }))
    await slowly(page, '**/api/orgs/acme/agents')
    await page.getByRole('button', { name: 'Pause Builder' }).focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    expect(await page.getByRole('table').count()).toBe(1)
    expect(await focused(page)).toMatch(/^Pause ?Builder$/)
    // a second press while the first is on its way sends nothing
    let sent = 0
    page.on('request', (request) => { if (request.url().endsWith('/pause')) sent++ })
    await page.waitForTimeout(1500)
    await page.unroute('**/pause')
    await page.route('**/pause', async (route) => { await Bun.sleep(800); await route.fulfill({ json: { ok: true } }) })
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1000)
    expect(sent).toBe(1)
  }, 20_000)

  test('a closed dialog gives the focus back to what opened it', async () => {
    const page = await open('/orgs/acme/agents')
    for (const name of ['Hire agent', 'Retire Builder']) {
      await page.getByRole('button', { name }).first().focus()
      await page.keyboard.press('Enter')
      // Headless UI's dialog element has no size of its own, so wait for it to exist and settle
      await page.getByRole('dialog').waitFor({ state: 'attached' })
      await page.waitForTimeout(400)
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      expect(await focused(page)).toBe(name)
    }
    await page.setViewportSize({ width: 375, height: 800 })
    await page.getByRole('button', { name: 'Open navigation' }).focus()
    await page.keyboard.press('Enter')
    await page.getByRole('dialog').waitFor({ state: 'attached' })
    await page.waitForTimeout(600)
    expect(await focused(page)).toBe('Close navigation')
    await page.keyboard.press('Enter')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    expect(await focused(page)).toBe('Open navigation')
  }, 30_000)

  test('a page that is slow to open says so at once', async () => {
    const page = await open('/orgs/acme')
    await slowly(page, '**/api/orgs/acme/lessons', 2000)
    await page.getByRole('link', { name: 'Lessons', exact: true }).click()
    await page.waitForTimeout(800)
    expect(await page.locator('.nuxt-loading-indicator').evaluate(el => getComputedStyle(el).opacity)).toBe('1')
  }, 20_000)

  test('sending a rejection does not spin the approve button', async () => {
    const page = await open(seed.cards.page)
    await page.route('**/decide', async (route) => { await Bun.sleep(1500); await route.fulfill({ json: { ok: true } }) })
    await page.getByRole('button', { name: 'Reject', exact: true }).click()
    await page.locator('textarea').fill('Not this quarter')
    await page.getByRole('button', { name: 'Reject', exact: true }).click()
    await page.waitForTimeout(300)
    expect(await page.locator('button:has(.animate-spin)').allInnerTexts()).toEqual(['Reject'])
    expect(await page.getByRole('button', { name: 'Approve' }).isDisabled()).toBe(true)
  }, 20_000)

  test('on a phone the row actions are on screen', async () => {
    for (const [path, name] of [['runs', /^Stop$/], ['agents', /^Retire /], ['routines', /Delete/]] as const) {
      const page = await open(`/orgs/acme/${path}`, { width: 375 })
      const box = await page.getByRole('table').getByRole('button', { name }).first().boundingBox()
      expect([path, box!.x >= 0 && box!.x + box!.width <= 375]).toEqual([path, true])
    }
  }, 30_000)

  test('badges have enough contrast in light and dark', async () => {
    const bad: string[] = []
    for (const dark of [false, true]) {
      for (const path of ['/orgs/acme', '/orgs/acme/runs', '/orgs/acme/routines', '/orgs/acme/agents', '/orgs/acme/approvals', '/orgs/acme/cards']) {
        const page = await open(path, { dark })
        const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
        bad.push(...violations.flatMap(v => v.nodes.map(n => `${path}${dark ? ' dark' : ''}: ${n.target.join(' ')}`)))
      }
    }
    expect(bad).toEqual([])
  }, 60_000)

  test('icons tell statuses and kinds apart, and keep their words on a wide screen', async () => {
    const inbox = await open('/me/inbox')
    const shapes = await inbox.locator('main li a > svg').evaluateAll(icons => icons.map(icon => icon.innerHTML))
    expect(shapes.length).toBe(await inbox.locator('main li').count())
    expect(new Set(shapes).size).toBe(shapes.length) // the seed asks for one decision of each kind

    const list = await open('/orgs/acme/runs')
    const badges = await list.locator('tbody td:first-child > *').evaluateAll(all => all.map(b => [b.textContent!.trim(), !!b.querySelector('svg')]))
    expect(badges.sort()).toEqual([['Done', true], ['Failed', true], ['Queued', true], ['Running', true]])

    for (const [width, worded] of [[1280, true], [375, false]] as const) {
      const page = await open('/orgs/acme/agents', { width })
      const retire = page.getByRole('button', { name: 'Retire Builder' })
      expect((await retire.getByText('Retire', { exact: true }).boundingBox())!.width > 1).toBe(worded)
      expect((await retire.boundingBox())!.width).toBeGreaterThanOrEqual(worded ? 24 : 44)
    }
  }, 30_000)

  // last: it finishes the running run
  test('the runs page moves while a run is going and follows its status', async () => {
    const page = await open('/orgs/acme/runs')
    const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Stop' }) }).filter({ hasText: 'running' })
    const before = await row.locator('td').nth(5).innerText()
    await page.waitForTimeout(2100)
    expect(await row.locator('td').nth(5).innerText()).not.toBe(before)
    await env.db.update(runs).set({ status: 'done', finishedAt: new Date() }).where(eq(runs.id, running))
    const nc = await connect({ servers: env.natsUrl })
    nc.publish(`factory.run.status.${seed.orgId}.${running}`, '{"status":"done"}')
    await nc.flush()
    await row.waitFor({ state: 'detached', timeout: 5000 })
    await nc.close()
  }, 20_000)
})
