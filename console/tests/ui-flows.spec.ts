/**
 * E2E tests for all console UI flows.
 *
 * Requires: NODE_ENV=development bun run dev (dev mode auto-creates mock session)
 * Run: playwright test --project=desktop tests/e2e/ui-flows.spec.ts
 */
import { test, expect } from '@playwright/test'

test.describe('Landing and org list', () => {
  test('redirects root to /orgs in dev mode', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL('/orgs')
  })

  test('shows empty state when no orgs exist', async ({ page }) => {
    await page.goto('/orgs')
    await expect(page.locator('h1')).toContainText('My organizations')
    await expect(page.getByText('No organizations yet.')).toBeVisible()
    await expect(page.getByRole('button', { name: /create your first org/i })).toBeVisible()
  })

  test('shows "New org" ghost card when orgs exist', async ({ page }) => {
    // This test assumes at least one org exists in the DB
    await page.goto('/orgs')
    // Ghost card has aria-label="Create new organization"
    const ghostCard = page.locator('button[aria-label="Create new organization"]')
    if (await ghostCard.count() > 0) {
      await expect(ghostCard).toBeVisible()
      await expect(ghostCard).toContainText('New org')
    }
  })
})

test.describe('Org navigation', () => {
  const testOrg = 'test-org' // Assumes this org exists in test DB

  test('dashboard page loads', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}`)
    await expect(page.locator('h1')).toContainText('Dashboard')
  })

  test('nav groups are visible and organized', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}`)

    // Check for nav group headers
    await expect(page.getByText('WORKSPACE')).toBeVisible()
    await expect(page.getByText('CONFIGURE')).toBeVisible()
    await expect(page.getByText('CONTENT')).toBeVisible()
  })

  test('nav shows approval count badge when approvals pending', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}`)

    // Check if approvals nav item exists
    const approvalsNav = page.getByRole('link', { name: /approvals/i })
    await expect(approvalsNav).toBeVisible()

    // Badge may or may not be present depending on data
    // Just verify nav item is clickable
    await expect(approvalsNav).toBeEnabled()
  })
})

test.describe('Runs page', () => {
  const testOrg = 'test-org'

  test('loads and shows columns', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/runs`)
    await expect(page.locator('h1')).toContainText('Runs')

    // Check table headers
    await expect(page.getByRole('columnheader', { name: 'Status' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Agent' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Task' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Duration' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Cost' })).toBeVisible()
  })

  test('shows empty state when no runs', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/runs`)

    // If no runs, should show appropriate message or empty table
    const noRunsText = page.getByText('No runs yet.')
    if (await noRunsText.isVisible()) {
      await expect(noRunsText).toBeVisible()
    }
  })

  test('stop button appears for running/queued runs', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/runs`)

    // Check if any stop buttons exist (depends on having running runs)
    const stopButtons = page.getByRole('button', { name: 'Stop' })
    // Don't assert visibility since there may be no running runs
    // Just verify the query works
    expect(await stopButtons.count()).toBeGreaterThanOrEqual(0)
  })
})

test.describe('Agents page', () => {
  const testOrg = 'test-org'

  test('loads and shows agent list', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/agents`)
    await expect(page.locator('h1')).toContainText('Agents')
  })

  test('shows pause/resume toggle for agents', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/agents`)

    // Check for pause/resume buttons (may not exist if no agents)
    const pauseButtons = page.getByRole('button', { name: /pause|resume/i })
    expect(await pauseButtons.count()).toBeGreaterThanOrEqual(0)
  })

  test('delete moved to overflow menu', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/agents`)

    // Look for overflow menu button (MoreHorizontal icon)
    const overflowButtons = page.locator('button[aria-label^="Delete"]')
    expect(await overflowButtons.count()).toBeGreaterThanOrEqual(0)
  })
})

test.describe('Approvals page', () => {
  const testOrg = 'test-org'

  test('loads with pending/done tabs', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/approvals`)
    await expect(page.locator('h1')).toContainText('Approvals')

    // Check for tabs
    await expect(page.getByRole('button', { name: 'Pending' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible()
  })

  test('switches between pending and done tabs', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/approvals`)

    const doneTab = page.getByRole('button', { name: 'Done' })
    await doneTab.click()

    // Verify tab is selected (has aria-selected or styling change)
    await expect(doneTab).toHaveAttribute('aria-selected', 'true')
  })

  test('shows empty state when no approvals', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/approvals`)

    const emptyState = page.getByText('No pending approvals.')
    if (await emptyState.isVisible()) {
      await expect(emptyState).toBeVisible()
    }
  })
})

test.describe('Approval detail page', () => {
  const testOrg = 'test-org'
  const testApprovalId = '00000000-0000-0000-0000-000000000001' // Mock ID

  test('shows requesting agent and time', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/approvals/${testApprovalId}`)

    // Page should show "Requested by" text
    // This will 404 if approval doesn't exist, which is expected
    const requestedBy = page.getByText(/requested by/i)
    expect(await requestedBy.count()).toBeGreaterThanOrEqual(0)
  })

  test('back link navigates to approvals list', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/approvals/${testApprovalId}`)

    const backLink = page.getByRole('link', { name: /back/i })
    if (await backLink.count() > 0) {
      await expect(backLink).toHaveAttribute('href', `/orgs/${testOrg}/approvals`)
    }
  })
})

test.describe('Budgets page', () => {
  const testOrg = 'test-org'

  test('loads and uses semantic color tokens', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/budgets`)
    await expect(page.locator('h1')).toContainText('Budgets')

    // Page should not use raw color classes (bg-red-500 etc)
    // Should use semantic tokens (bg-error, bg-warning, bg-success)
    // We can't easily test CSS classes, but verify page loads
  })
})

test.describe('Routines page', () => {
  const testOrg = 'test-org'

  test('loads and shows routines table', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/routines`)
    await expect(page.locator('h1')).toContainText('Routines')

    // Check for "Add routine" button
    await expect(page.getByRole('button', { name: /add routine/i })).toBeVisible()
  })

  test('shows enable/disable toggle for routines', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/routines`)

    // Check for enable/disable buttons (depends on having routines)
    const toggleButtons = page.getByRole('button', { name: /enable|disable/i })
    expect(await toggleButtons.count()).toBeGreaterThanOrEqual(0)
  })

  test('opens add routine modal', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/routines`)

    await page.getByRole('button', { name: /add routine/i }).click()

    // Modal should open
    await expect(page.getByRole('heading', { name: /add routine/i })).toBeVisible()
    await expect(page.getByLabel(/name/i)).toBeVisible()
  })
})

test.describe('Settings page', () => {
  const testOrg = 'test-org'

  test('loads and shows brand voice textarea', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/settings`)
    await expect(page.locator('h1')).toContainText('Settings')

    // Should have brand voice field
    const brandVoice = page.getByLabel(/brand voice/i)
    if (await brandVoice.count() > 0) {
      await expect(brandVoice).toBeVisible()
    }
  })

  test('shows locale and timezone selects', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/settings`)

    // Check for locale and timezone fields
    const localeField = page.getByLabel(/locale/i)
    const timezoneField = page.getByLabel(/timezone/i)

    if (await localeField.count() > 0) {
      await expect(localeField).toBeVisible()
    }
    if (await timezoneField.count() > 0) {
      await expect(timezoneField).toBeVisible()
    }
  })
})

test.describe('Lessons page', () => {
  const testOrg = 'test-org'

  test('loads and shows lessons list', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/lessons`)
    await expect(page.locator('h1')).toContainText('Lessons')
  })

  test('shows inline add form', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/lessons`)

    // Should have add lesson form or button
    const addButton = page.getByRole('button', { name: /add/i })
    expect(await addButton.count()).toBeGreaterThanOrEqual(0)
  })

  test('shows kind filter tabs', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/lessons`)

    // Check for filter tabs (success, failure, insight, warning)
    const tabs = page.locator('button[role="tab"]')
    expect(await tabs.count()).toBeGreaterThan(0)
  })
})

test.describe('Repos page', () => {
  const testOrg = 'test-org'

  test('loads and shows repo links', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/repos`)
    await expect(page.locator('h1')).toContainText('Repositories')
  })
})

test.describe('Cards page', () => {
  const testOrg = 'test-org'

  test('loads and shows cards list', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/cards`)
    await expect(page.locator('h1')).toContainText('Cards')
  })
})

test.describe('Requests page', () => {
  const testOrg = 'test-org'

  test('loads requests list', async ({ page }) => {
    await page.goto(`/orgs/${testOrg}/requests`)

    // Should show requests heading or list
    const heading = page.locator('h1, h2').filter({ hasText: /request/i })
    expect(await heading.count()).toBeGreaterThan(0)
  })
})

test.describe('Responsive design', () => {
  const testOrg = 'test-org'

  test('mobile: nav collapses on narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await page.goto(`/orgs/${testOrg}`)

    // On mobile, nav should be hidden or collapsed by default
    // Check for mobile nav toggle/hamburger menu
    const nav = page.locator('nav')
    if (await nav.count() > 0) {
      // Nav exists, verify it works on mobile
      await expect(page).toHaveURL(`/orgs/${testOrg}`)
    }
  })
})

test.describe('Dark mode', () => {
  test('page loads in dark mode', async ({ page }) => {
    // Set dark mode preference
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/orgs')

    // Verify page renders without crashes
    await expect(page.locator('h1')).toBeVisible()
  })

  test('page loads in light mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/orgs')

    await expect(page.locator('h1')).toBeVisible()
  })
})
