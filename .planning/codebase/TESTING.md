# Testing Patterns

**Analysis Date:** 2026-11-30

## Test Framework

**Runners (four, one per stack):**
- Lanes/hooks: bash + `python3` unittest, driven by `tests/run-safety.sh` (runs every `tests/test-*.sh` and `tests/test_*.py`, continues after failure, fails at the end).
- Rust: `cargo test` with inline `#[cfg(test)] mod tests` in `factory-cli/src/hook/*.rs` (6 modules); shell-level coverage of CLI subcommands lives in `tests/test-*.sh`.
- Console: `bun:test` (`describe`/`test`/`expect`/`beforeAll`/`afterAll`); Playwright `@playwright/test` for `*.spec.ts` (`console/playwright.config.ts`, desktop + Pixel 5 projects, `BASE_URL` default `http://localhost:3000`); `@axe-core/playwright` for a11y.
- Crews: `uv run ruff check .` and `uv run pytest -m "not live"`. No pytest tests or config exist under `crews/` (only `crews/evals/{spec,launch}`), so pytest collects nothing.

**Assertion Library:** `expect` (bun), `assert!` (Rust), `unittest` asserts (Python), `fail()`/`ok()` helpers (bash).

**Run Commands:**
```bash
bash tests/run-safety.sh                    # Offline safety suite (all lanes)
bash tests/test-card.sh                     # One suite
cd factory-cli && cargo test                # Rust unit tests
cd console && bun test tests                # Console unit (also picks up *.spec.ts — those fail under bun)
cd console && bun test tests/integration    # Needs Docker (testcontainers)
cd console && bunx playwright test          # E2E, needs running dev server
cd crews && uv run ruff check . && uv run pytest -m "not live"
```

**Known state (2026-11-30):** `cargo test` 67/67; safety suite fails only `tests/test-release.sh` (missing `.github/scripts/publish-release.sh`). No CI: every gate runs locally.

## Test File Organization

**Location:**
- Lane tests: `tests/` at repo root, fixtures in `tests/fixtures/`, shared libs `tests/merge-gate-lib.sh`.
- Console: separate `console/tests/` (not co-located); integration in `console/tests/integration/`; `console/tests/e2e/` holds only a README.
- Rust: co-located `#[cfg(test)]` at the bottom of each hook file.

**Naming:**
- `tests/test-<script>.sh` for bash scripts, `tests/test_<module>.py` for Python scripts.
- `*.test.ts` = bun; `*.spec.ts` = Playwright (`a11y.spec.ts`, `mobile.spec.ts`, `ui-flows.spec.ts`).

**Structure:**
```
tests/                 test-*.sh, test_*.py, fixtures/, run-safety.sh
console/tests/         *.test.ts (bun), *.spec.ts (playwright)
console/tests/integration/  helpers.ts + *.test.ts (testcontainers)
factory-cli/src/hook/  inline mod tests
```

## Test Structure

**Suite Organization (console unit, `console/tests/security.test.ts`):**
```typescript
// Session sealing and the org access rules. Run: bun test tests/security.test.ts
import { describe, expect, test } from 'bun:test'

describe('org access', () => {
  test('viewers and unknown roles cannot write', () => {
    for (const role of ['viewer', 'build-agent', 'nonsense'])
      for (const method of ['POST', 'PATCH', 'DELETE']) expect(canAccess(role, method)).toBe(false)
  })
})
```
Table-driven loops inside one `test` are the norm for matrices.

**Bash suite skeleton (`tests/test-card.sh`):**
```bash
set -euo pipefail
cd "$(dirname "$0")"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
fail() { echo "FAIL: $1" >&2; exit 1; }
pass=0; ok() { pass=$((pass + 1)); echo "  ✅ $1"; }
```

**Python suite (`tests/test_approval.py`):** load the script under test by path with `importlib.util.spec_from_file_location(..., ROOT / "scripts/factory-approval.py")`, then `class XTests(unittest.TestCase)`. Docstring states "Offline ... no board writes".

**Rust (`factory-cli/src/hook/guard_secrets.rs`):**
```rust
#[cfg(test)]
mod tests {
    use super::*;
    fn matches(text: &str) -> bool { secret_re().is_match(text) }
    #[test]
    fn test_deny_dotenv() { assert!(matches("cat .env")); }
}
```

**Patterns:**
- Setup: `beforeAll` starts containers and seeds org → agent → repoLink → card → task → run (`console/tests/integration/queue.test.ts`), with a 90 s timeout.
- Teardown: `afterAll(async () => { await env.stop() })`; bash uses `trap 'rm -rf "$TMP"' EXIT`.
- Tests that mutate shared seed rows restore them at the end (`// restore` in `queue.test.ts`).

## Mocking

**Framework:** None (no `mock()` from bun:test). Fakes instead:
- Fake CLIs on `PATH`: write `$TMP/bin/gh` that logs each call to `$FAKE_LOG` and answers by query shape (`tests/test-card.sh`). Assert on call counts to pin API cost.
- In-process h3 app for cookie tests: `createApp()` + `toWebHandler(app)(new Request(...))` (`console/tests/security.test.ts`).
- Real Postgres/NATS via `testcontainers` `GenericContainer` (`console/tests/integration/helpers.ts`), migrations applied from `console/server/db/migrations`.

**What to Mock:** `gh`, `git` remotes, network, GitHub API — everything that writes outside the machine. Safety suites must stay offline.

**What NOT to Mock:** the database in integration tests (use containers); crypto/session sealing; pure functions like `canAccess`, `orgSlugFromPath`.

## Fixtures and Factories

**Test Data:**
```typescript
const [org] = await env.db.insert(orgs).values({ slug: 'queue-int', name: 'Queue Org' }).returning()
```
Inline literals; no factory library. Use invented, neutral data (`acme`, `x/y`, `a@test.local`), never real names or market text.

**Location:** `tests/fixtures/` (lane JSON/text fixtures), inline constants in `console/tests/*`, `crews/evals/spec/cases.json` (paid evals, kept out of the offline suite).

## Coverage

**Requirements:** None enforced; no coverage tooling configured.

**View Coverage:**
```bash
cd console && bun test --coverage tests
```

## Test Types

**Unit Tests:** `console/tests/*.test.ts` (format, attachments, rbac, security, ui-compat); Rust inline tests for guard hooks.

**Integration Tests:** `console/tests/integration/` (authz matrix against a production build, budget, queue admission, rbac) — need Docker.

**E2E Tests:** Playwright `console/tests/*.spec.ts`; `ui-flows.spec.ts` needs `NODE_ENV=development bun run dev` (dev mock session).

**Evals:** `evals/`, `crews/evals/` — paid/live, never in `run-safety.sh`.

## Common Patterns

**Async Testing:**
```typescript
test('paused agent → blocked', async () => {
  const result = await admissionCheck(env.db, run)
  expect(result.allowed).toBe(false)
  expect(result.reason).toContain('paused')
})
```

**Error Testing:**
```typescript
await expect(readSession('anything', '')).rejects.toThrow('SESSION_SECRET')
expect(await readSession(forged, SECRET)).toBeNull()
```

**Adding a test:** new `factory` subcommand → `tests/test-<name>.sh` (auto-picked up by `run-safety.sh`); new console util → `console/tests/<name>.test.ts`; DB-dependent behaviour → `console/tests/integration/`.

---

*Testing analysis: 2026-11-30*
