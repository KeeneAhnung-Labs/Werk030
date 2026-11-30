# Spec contract — what every spec asserts and captures

Read this before writing, retrofitting or judging any spec under `e2e/paths/` or
`e2e/flows/`. The iteration worker follows it for every cell; the orchestrator uses it
to decide what counts as green.

## Per-spec expectations (HARD ASSERTIONS — every spec MUST include these)

A 200 response with a blank body is a bug, not a green test. Every spec
under `e2e/paths/` must enforce these checks before declaring the cell
green. If any of these fire, the cell is `[b]` (file a GH issue).

1. **No console errors** — `expect(report.forensics.consoleErrors).toEqual([])`
   at end of test. Filter only by `level === 'error'` (warnings allowed).
2. **No uncaught page errors** — `expect(report.forensics.pageErrors).toEqual([])`
   (driven by `page.on('pageerror', ...)` in the fixture).
3. **No 5xx network responses** — assert no entry in
   `report.forensics.failedRequests` has `status >= 500`. Surface URL +
   status + body snippet in the bug report.
4. **No 401/403 on auth-required pages** — assert no `failedRequests`
   entry has status 401 or 403, unless the test explicitly asserts an
   unauthorized path.
5. **Non-blank body — per page type:**
   - `list-page`: ≥1 `[role="row"]` OR an empty-state element with text
     matching `t('common.empty.*')`. Neither = bug.
   - `detail-page`: ≥3 documented key fields each have non-empty text
     (not `—`, not whitespace, not `null`).
   - `form-page`: every documented field renders (label + input). Submit
     button enabled when valid.
   - `settings-page`: ≥1 editable field present + Save button visible.
   - `dashboard-page`: ≥1 widget shows non-placeholder data (not all `—`).
   - `modal/drawer`: dialog has ≥1 interactive element OR ≥30 chars of
     body text (not just header + close).
   - `public-page`: hero text or primary CTA visible.
   - `wizard` / `import-flow`: step 1 fully renders + Next/Continue button
     present.

If a page's "expected content" hasn't been documented yet, the worker
must add a one-line entry to `docs/factory-qa/page-types.md` under
"Locked overrides" before writing the spec, e.g.

  `/orders → list-page (expects: ≥1 row OR empty-state "No orders yet")`

This documents the contract so future iters don't drift.

## Forensics capture per spec (MANDATORY)

For every spec run, the report-fixture must capture and persist:

| Artifact | Path | Why |
|----------|------|-----|
| Screenshot per `report.step()` | `docs/factory-qa/report/<slug>/tc-N/<locale>/*.jpg` | UI regression baseline (already wired) |
| Console errors | `docs/factory-qa/report/<slug>/tc-N/<locale>/console.log` | Hard-fail input + bug-report attachment |
| Page errors (uncaught JS) | same path, `pageerrors.log` | Hard-fail input |
| Network HAR | `docs/factory-qa/report/<slug>/tc-N/<locale>/network.har` | 4xx/5xx detection + request replay |
| Network summary JSON | `docs/factory-qa/report/<slug>/tc-N/<locale>/network.json` | grep-friendly: `{url, method, status, size}[]` |
| Sentry probe | `docs/factory-qa/report/<slug>/tc-N/sentry-events.json` | Server-side errors with `source=factory-qa` tag, filtered by start/end timestamp |

The fixture **already captures** all of the above via
`e2e/lib/report-fixture.ts`. Disk writes are gated behind
`FACTORY_QA_FORENSICS=1`, which the orchestrator sets for every iter. The Sentry probe needs `SENTRY_AUTH_TOKEN`; if missing, it
logs `sentryProbeSkippedReason` and continues.

**API:** access via `report.forensics.{consoleErrors, pageErrors,
failedRequests, networkSummary, sentryEvents}`. The HAR file is written
to `docs/factory-qa/report/_forensics/<test-title>/<project>.har`.

**Iter 2's first fixture-touching commit:** retrofit the hard
assertions ("Per-spec expectations" above) onto the 5 existing specs in
`e2e/paths/` (login, dashboard, orders, orders-new, order-detail). One
commit:

  `🧪 [test] factory-qa: retrofit forensics assertions onto existing specs`

When a `[b]` is filed, the bug body produced for `factory-qa-file-bug.sh`
MUST carry these artifacts in its folded Evidence table (writing-standard.md § 3):
console and page errors → `Error + stack` and `Logs` (with the
`docs/factory-qa/report/<slug>/tc-N/<locale>/*.log` paths), the HAR →
`HAR / API sample` (path + the top failing requests, max 5), Sentry event ids →
`Sentry`.
