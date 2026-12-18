# Codebase Concerns

**Analysis Date:** 2026-11-30

Severity scale: **Critical** (breaks a hard rule or the core run path), **High** (security or correctness gap with real impact), **Medium** (degrades reliability or maintainability), **Low** (hygiene).

Sections 1–6 verify gaps already listed in `docs/RENAME-PLAN.md` §8 and `docs/03-DELIVERY-PLAN.md` §8–§9; each cites its source. Section 7 holds **new findings** not recorded in those docs. All findings come from reading the code; none was confirmed by running it.

## Tech Debt

**Two drifting copies of lane glue (Medium, RENAME-PLAN §8.3.1):**
- Issue: `factory-cli/src/cmd/impl/*.py` (embedded via `include_str!`) and `scripts/factory-*` hold separate copies that differ.
- Files: `factory-cli/src/cmd/impl/status.py`, `scripts/factory-status.py`, `factory-cli/src/cmd/impl/skills_ready.py`
- Impact: Fixes land in one copy only; the binary and shims behave differently.
- Fix approach: Keep the `impl/` copy, make each `scripts/factory-*` a one-line `exec factory <subcommand> "$@"` shim.
- Note: RENAME-PLAN §8.3.1 cites `stf/src/cmd/impl/*`; the path is now `factory-cli/src/cmd/impl/`.

**Hardcoded default model IDs (Low, RENAME-PLAN §8.3.2):**
- Files: `console/server/db/schema.ts` (`agents.model` default), crew prompts in `crews/crews/`
- Fix approach: Move to config / org settings.

**Paperclip adapter imported but not a dependency (Medium, RENAME-PLAN §8.3.3):**
- Files: `console/workers/adapter.ts:1`, `console/workers/adapter.ts:78`; absent from `console/package.json`
- Impact: Dynamic import always fails; every run takes the `claude -p` fallback.
- Fix approach: Decide the adapter contract (discovery), then add the package or delete the path and the spike.

**Stub crew HTTP path instead of NATS (Medium, RENAME-PLAN §8.1.6):**
- Files: `console/workers/adapter.ts:42-50` (`shortcut:` comment — POSTs to `${CREWS_URL}/run` with `_subject` in the body)
- Impact: The documented NATS subjects `factory.crew.*` are subscribed in `crews/main.py:97` but nothing publishes to them; `factory.crew.marketing-seo` has no publisher anywhere.

**Missing references cited by AGENTS.md (Low):**
- `signedProxyHeaders` (AGENTS.md rule 2) does not exist in `console/server/utils/`; only a docstring in `crews/auth.py:1` names it.
- `factory-cli/src/cmd/run.rs` (AGENTS.md "Adding a command") does not exist; dispatch lives in `factory-cli/src/cmd/mod.rs` / `factory-cli/src/main.rs`.
- Fix approach: Update AGENTS.md or add the helper.

**Packaging gaps (Medium):**
- `docker/Dockerfile.console:9` and `docker/Dockerfile.workers:9` copy `bun.lockb*`, but the repo has `console/bun.lock` — builds install unlocked dependencies.
- Resolved in Phase 2 (02-03): `crews/` is a uv project with `pyproject.toml` and `uv.lock`, and `uv run pytest -m "not live"` runs the 8 tests in `crews/tests/test_seo.py`. The old `requirements.txt` is gone.
- No CI: `.github/` absent (RENAME-PLAN §8.3.4).

## Known Bugs

**`claimNextRun` reads the wrong result shape (Critical, RENAME-PLAN §8.1.1):**
- Files: `console/workers/queue.ts:15-25`
- Symptoms: `rows.rows[0]` is node-postgres shape; `useDb` is postgres-js, so the claimed run is likely always `null` (or throws). Queue never executes.
- Fix: Use the postgres-js result (array) or Drizzle query builder; add an integration test against real Postgres (`console/tests/integration/queue.test.ts`).

**Admission counts the run itself and cancels refused runs (Critical, RENAME-PLAN §8.1.2, AGENTS.md rule 8):**
- Files: `console/workers/queue.ts:29-58` (check), `console/workers/queue.ts:61-64` (sets `status: 'cancelled'`)
- Symptoms: Claim marks the run `running` before `admissionCheck`, so effective caps are 3 total / 1 opus. Refused runs — including budget hard-stop and paused agent — are cancelled, not re-queued.
- Fix: Exclude `run.id` from the counts (or check before claiming) and set refused runs back to `queued`.

**Agents vs principals FK mismatch (High, RENAME-PLAN §8.1.3):**
- Files: `console/workers/routines.ts:41`, `console/workers/routines.ts:53`
- Symptoms: Routines insert `agents.id` into FKs pointing at `principals`; hiring an agent creates no principal row. Breaks rule 3 ("agents are principals").

**Runs execute in an empty temp repo and cost is always 0 (Critical, RENAME-PLAN §8.1.4):**
- Files: `console/workers/adapter.ts:64-110`
- Symptoms: `git init` on an empty dir, not a worktree; `claude -p` fallback reports cost 0, so `recordBudgetSpend` (`queue.ts:114`) never accrues and the FNFR-51 hard stop can never trigger.

**Crew dispatch, GitHub sync and scoring never called (High, RENAME-PLAN §8.1.6):**
- Files: `console/workers/index.ts:2-6` imports only `claimNextRun`, `executeRun`, `fireRoutines`, `computeWeeklyMetrics`. `dispatchToCrew()` (`adapter.ts`), `syncOrg()` (`github-sync.ts`) and `scoring.ts` are dead code.

**Failed runs reset the task to `pending` (Medium, new — see §7).**

## Security Considerations

**HMAC canonical JSON mismatch between workers and crews (High, RENAME-PLAN §8.1.5, FNFR-34):**
- Files: `console/workers/adapter.ts:39`, `crews/auth.py:8-9`
- Risk: Python `json.dumps` escapes non-ASCII (`ensure_ascii=True`); TS doesn't. Any accented text fails verification.
- Also: `JSON.stringify(obj, keysArray)` uses the key array as an allow-list at **every** depth — nested keys not in the top-level list are silently dropped from the signed string, and nested keys are not sorted. Python sorts all depths. Any nested task payload will fail verification (new detail, see §7). Latent today: the payload built at `adapter.ts:38` is flat (`description`, `run_id`), so it breaks only once a nested field is added.
- Fix: One canonicalizer spec with shared test vectors in both languages (`ensure_ascii=False`, recursive key sort).

**No replay store and unsigned subject (High, RENAME-PLAN §8.1.5):**
- Files: `crews/auth.py:20-35`, `crews/main.py:38`, `console/workers/adapter.ts:46`
- Risk: Any signed message can be replayed for 300 s; `_subject` is outside the MAC, so a captured spec payload can be redirected to the launch/marketing crew.
- Fix: Include subject in the signed string; keep a `run_id`+`timestamp` nonce set for the 300 s window.

**Audit log append-only by convention only (High, RENAME-PLAN §8.2.1, FNFR-38, rule 10):**
- Files: `console/server/db/migrations/0001_initial.sql:50` (`REVOKE` commented out); `console/server/db/migrations/0004_approvals.sql:18` revokes from `PUBLIC` only (does not bind the table owner); `console/server/api/orgs/[slug]/approvals/[id]/decide.post.ts:33-37` and `console/server/api/me/approvals/[id]/decide.post.ts:34` UPDATE `approval_requests`.
- Fix: Separate migration role vs app role; enforce with REVOKE or a trigger that rejects UPDATE/DELETE.

**Org middleware fails open-ish (High, RENAME-PLAN §8.2.2, FNFR-04 vs authz):**
- Files: `console/server/middleware/org.ts:17-21`
- Risk: Membership lookup error returns `{ _degraded: true }` (200) instead of halting; the authorization check should fail closed with an error status.

**Webhook returns 200 on internal errors (Medium, RENAME-PLAN §8.2.3):**
- Files: `console/server/api/github/webhook.post.ts` (signature check itself is sound: `timingSafeEqual`, `webhook.post.ts:11-13`)
- Fix: Return 5xx after verification failures inside processing so GitHub retries.

**Merge-gate approval accepts any writer (High, RENAME-PLAN §8.2.4, FRN-08):**
- Files: `factory-cli/src/cmd/impl/approval.py:77-135`
- Risk: PR author or the agent bot account can post `done` and pass the human gate. Breaks rule 3.

**Guard hooks fail open; no run isolation (High, RENAME-PLAN §8.2.5):**
- Files: `factory-cli/src/hook/`, `hooks/`
- Risk: Hooks exit 0 on their own errors, run inside the agent process; OPA never evaluated; no container/network isolation. Discovery work, not a quick fix.

**Codex backend enables network (Medium, RENAME-PLAN §8.2.6):**
- Files: `lane.sh` (`network.enabled=true`)

**BFF never passes JWT downstream (rule 2):**
- Current state: No downstream call carries a user token today, but only because there is no BFF→crews call at all; the `signedProxyHeaders` helper the rule depends on does not exist. Low risk now; becomes High once BFF→crews calls are added.

## Performance Bottlenecks

**Polling loops in workers:**
- Files: `console/workers/index.ts:38-55` (`setInterval` for queue, routines, metrics)
- Problem: One run claimed per tick; `executeRun` awaited inline up to the 300 s crew timeout (`adapter.ts:49`), so a slow crew stalls the queue.
- Improvement path: Run executions concurrently up to the cap; wake on NATS instead of polling.

**N+1 queries in approvals list:**
- Files: `console/server/api/orgs/[slug]/approvals/index.get.ts:21-23`
- Problem: Two queries per approval row (task, then card) in a loop.
- Improvement path: One join on `tasks`/`cards` filtered by `org_id`.

## Fragile Areas

**Queue/admission/budget path:**
- Files: `console/workers/queue.ts`, `console/workers/budget.ts`, `console/workers/adapter.ts`
- Why fragile: Four Critical bugs above interact; the path has never run end to end (RENAME-PLAN §8.1 heading).
- Safe modification: Fix with `console/tests/integration/queue.test.ts` and `budget.test.ts` running against Docker Postgres first.
- Test coverage: Integration tests exist but need Docker; unit tests do not exercise postgres-js shapes.

**Body-supplied IDs and per-route org checks (rule 5):**
- Files: `console/server/api/orgs/[slug]/agents/[id].patch.ts:24-33`, `console/server/api/orgs/[slug]/agents/[id].delete.ts:16-18`, `console/server/api/orgs/[slug]/agents/[id]/undo.post.ts:17-39`, `console/server/api/orgs/[slug]/tasks/[id]/handoff.post.ts:37-50`
- Why fragile: These select by `id` only and then compare `orgId` in code (or rely on a parent row's org). Correct today where the compare exists, but the UPDATE that follows filters by `id` alone — dropping the compare during a refactor leaks across tenants.
- Safe modification: Put `eq(x.orgId, org.id)` in every `where`, as `tasks/[id]/assign.post.ts:27` and `approvals/[id]/decide.post.ts:66` do.

**WebSocket membership check:**
- Files: `console/server/routes/_ws/runs.ts:15-29`
- Why fragile: Skips HTTP middleware and re-implements auth; it does derive the NATS subject from the DB org id (good). Any new `_ws` handler must copy this.

## Scaling Limits

**Concurrency caps:**
- Current capacity: Effective 3 runs / 1 opus (self-count bug, `queue.ts:33-45`) instead of 4 / 2 (FNFR-08).
- Limit: Single worker loop, one claim per tick.
- Scaling path: Fix self-count; multiple worker processes are safe thanks to `FOR UPDATE SKIP LOCKED` (`queue.ts:15-22`), but the cap check is not atomic across workers (two workers can both see 3 and start).

## Dependencies at Risk

**`@paperclipai/adapter-claude-local`:**
- Risk: Imported (`console/workers/adapter.ts:78`) but not declared; rule 13 limits use to the npm package.
- Migration plan: Declare it or remove the import (RENAME-PLAN §8.3.3).

**Unlocked Docker installs:**
- Risk: `bun.lockb*` glob matches nothing (`docker/Dockerfile.console:9`, `docker/Dockerfile.workers:9`); crews has no lockfile.
- Migration plan: Copy `bun.lock`, run `bun install --frozen-lockfile`; add `crews/pyproject.toml` + `uv.lock`.

## Missing Critical Features

**CI:**
- Problem: No `.github/workflows/` (RENAME-PLAN §8.3.4).
- Blocks: Enforcing `bash tests/run-safety.sh`, `cargo test`, `bun test tests` before merge.

**End-to-end run path:**
- Problem: Claim, admission, workspace, cost, dispatch and sync are each broken or unwired (RENAME-PLAN §8.1).
- Blocks: Every console-driven agent run, budgets, crew output.

## Test Coverage Gaps

**Crews:**
- What's not tested: HMAC verify, subject routing, crew outputs.
- Files: `crews/auth.py`, `crews/main.py` (no `crews/tests/`)
- Risk: Canonicalization mismatch goes unnoticed.
- Priority: High

**Cross-language HMAC vectors:**
- What's not tested: Same payload signed in TS verifies in Python.
- Files: `console/workers/adapter.ts:39`, `crews/auth.py:8`
- Priority: High

**E2E:**
- Covered since 17 Dec 2026 by `console/tests/integration/browser.test.ts` (decision pages, phone size, axe, taps). Not tested: signing in through ZITADEL.
- Priority: Medium

## 7 · New Findings (not in RENAME-PLAN §8 or DELIVERY-PLAN §8–§9)

1. **High — HMAC `JSON.stringify` replacer drops nested keys.** `console/workers/adapter.ts:39` passes `Object.keys(taskPayload).sort()` as a replacer array; JS applies it at all depths, so nested objects are signed with missing keys, while `crews/auth.py:9` signs the full sorted structure. Any non-flat payload fails verification.
2. **High — Any non-viewer member can change agent budget and model.** `console/server/api/orgs/[slug]/agents/[id].patch.ts:18-33` has no `requireOrgMember(event, org.id, 'owner')`; the org middleware only blocks viewers. Budget limits (FNFR-51, a money/red-lane setting) can be raised by an engineer. Fix: require owner for `budgetDailyUsd` changes.
3. **Medium — Failed runs reset the task to `pending`.** `console/workers/queue.ts:117-119` sets `tasks.status` to `'pending'` on failure instead of `'needs-you'` with an approval request (rule 3); failed work silently loops back.
4. **Medium — Routes missing the `_degraded` wrapper (rule 6, FNFR-04).** `console/server/api/orgs/index.post.ts` has no `_degraded` fallback (health/auth/webhook are expected exceptions).
5. **Medium — Cap check not atomic across worker processes.** `console/workers/queue.ts:33-45` counts then proceeds with no lock; two workers can each admit a 4th/5th run.
6. **Medium — Empty-string secret default.** `console/workers/adapter.ts:35` uses `process.env.CREWS_SERVICE_SECRET ?? ''` and signs with an empty key instead of refusing to start. Crews fail closed (`crews/main.py:53`), so runs fail with `unauthorized` rather than leak, but the misconfiguration is only visible at run time. Fix: check at worker startup.
7. **Low — Errors swallowed on status publish.** `console/workers/queue.ts:24`, `queue.ts:121` `.catch(() => {})` hide NATS failures; the browser never sees status and nothing is logged.
8. **Low — Doc path drift.** RENAME-PLAN §8.3.1 cites `stf/src/cmd/impl/*`; AGENTS.md cites `factory-cli/src/cmd/run.rs` and `signedProxyHeaders` in `console/server/utils/` — none exist.

---

*Concerns audit: 2026-11-30*
