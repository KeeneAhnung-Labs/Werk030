# E2E Tests

End-to-end tests for the Factory Console UI flows.

## Prerequisites

1. **Dev server running** in development mode:
   ```bash
   cd console
   NODE_ENV=development bun run dev
   ```

2. **Docker services running**:
   ```bash
   cd .. && docker compose up -d
   ```

3. **Test database seeded** (optional — tests handle empty states):
   ```bash
   bun run db:seed  # if seed script exists
   ```

## Running tests

```bash
# All E2E tests (desktop + mobile)
playwright test tests/e2e/

# Desktop only
playwright test --project=desktop tests/e2e/

# Mobile only
playwright test --project=mobile tests/e2e/

# Specific test file
playwright test tests/e2e/ui-flows.spec.ts

# UI mode (interactive)
playwright test --ui tests/e2e/

# Headed (see browser)
playwright test --headed tests/e2e/

# Debug mode
playwright test --debug tests/e2e/
```

## Test coverage

### Core flows
- ✅ Landing page → orgs list
- ✅ Empty states (no orgs, no runs, no approvals)
- ✅ Org navigation (dashboard, all pages)
- ✅ Nav groups (WORKSPACE/CONFIGURE/CONTENT)

### Feature pages
- ✅ **Runs**: agent column, task column, stop button
- ✅ **Agents**: pause/resume toggle, delete in overflow menu
- ✅ **Approvals**: pending/done tabs, detail page with requester
- ✅ **Routines**: enable/disable toggle, add modal
- ✅ **Settings**: brand voice, locale, timezone
- ✅ **Lessons**: kind filters, inline add form
- ✅ **Budgets**: semantic color tokens
- ✅ **Repos, Cards, Requests**: load correctly

### Cross-cutting
- ✅ Dark mode / light mode
- ✅ Mobile responsive (375px)
- ✅ Approval count badge on nav

## Dev mode notes

Tests run against `NODE_ENV=development` where:
- Mock session is auto-created (no real login)
- Root `/` redirects to `/orgs`
- CSP allows dev tools

## Test data

Tests assume a `test-org` slug exists in the database. To create:

```bash
# Via console UI
open http://localhost:3000/orgs
# Click "Create your first org"
# Slug: test-org, Name: Test Organization

# Or via script (if exists)
bun run scripts/seed-test-org.ts
```

Alternatively, update `testOrg` constant in test files to match your data.

## CI

Tests run in CI on every PR. CI uses:
- `docker compose up` for all services
- `bun run dev` in background
- `playwright test` after server ready

See `.github/workflows/e2e.yml` (if exists) for CI configuration.
