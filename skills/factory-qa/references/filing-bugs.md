# Filing QA findings

Read this before filing a finding (a `[b]` cell, a real regression red, a UX finding, a missing
SPEC section) or triaging the `source:qa` stream. The orchestrator and the iteration worker
both follow it; `scripts/factory-qa-file-bug.sh` enforces the body format.

## Findings land in clear GitHub Issues, NOT in markdown

Every `[b]` cell triggers the worker to call `scripts/factory-qa-file-bug.sh`.
The resulting Project card must be readable from the board without opening it.
Do **not** use legacy `[VFL]`, `verify-fix`, or `severity:P*` wording in new issue titles.

**Title format.** Pass only the short action/result as `--title`; the script prefixes the type
badge and the area (or the route when no area is given):

```text
<emoji> [<type>] <area>: <short action/result>
```

Examples:

```text
🐛 [bug] imports: CSV upload fails after submit
💄 [ui] settings-users: Add user button is a no-op
🧪 [test] orders: missing coverage for failed payment state
📝 [docs] delivery: SPEC section missing for dispatch flow
```

**Priority labels use plain words:**

- `priority:high` — urgent, release-blocking, data-loss, security/auth, money, or critical feature broken.
- `priority:medium` — important feature degraded, important edge case, a11y/i18n issue, or user confusion that should be fixed soon.
- `priority:low` — polish, cosmetic, copy, documentation, testability, or cleanup.

**Required labels:**

- Type: `bug`, `feature`, `ux`, `tests`, `docs`, or `tech-debt`.
- Source: `source:qa`.
- Priority: `priority:high`, `priority:medium`, or `priority:low`.
- Area: `area:<product-area>` when known (`area:settings`, `area:imports`, `area:admin-shell`, etc.).
- QA category when relevant: `qa:functional`, `qa:visual`, `qa:network`, `qa:console`, `qa:i18n`, `qa:a11y`, `qa:data`, `qa:testability`.
- Suggested skill owner when helpful: `skill:factory-build`, `skill:factory-qa`, `skill:ui-refine-loop`, or `skill:factory-review`. `skill:ui-refine-loop` marks a UI ticket for a human to run `/ui-refine-loop` on; the board never triggers it.

The script adds the issue to the resolved `Factory QA` project and moves it into the `Bug` column (override with `FACTORY_QA_TARGET_OPTION_NAME`) so a human (or `/factory-build` with `BUILD_LOOP_SOURCE_COLUMN=Bug`) can pick it up immediately. The repo's standalone feature project is not touched by this flow.

The `iteration-N.md` Section 3 is the per-iter audit (with `gh_issue: <N>` back-references); the GH issue is the durable tracker. The fix-commit message includes `(closes #<N>)` so the issue auto-closes on merge.

**Triage all loop-filed findings:**
```bash
gh issue list -l source:qa --state open
```

This is a carved exception to the project rule "ask before `gh issue create`": the loop is autonomous and unattended, so it is authorized to auto-file — but ONLY with the clear `source:qa` label and the body format in "Filing bugs to GitHub" below.

### Filing guardrails

`factory-qa-file-bug.sh` validates issue bodies before filing. It rejects weak tickets that are missing required sections or still contain placeholders like `TBD`, `<...>`, or `TODO:`. Do not bypass this with `FACTORY_QA_ALLOW_WEAK_BODY=1` during normal autonomous runs. `--check-body` runs only these checks and exits (0, or the refusal code) without calling `gh`; factory-collect's dry run uses it.

The script adds to every filed issue:

- `## Board summary` near the top for quick project-card context.
- A hidden `factory-qa-meta` block with route, spec, iteration, area, category, priority, type, and `fingerprint`.
- A deterministic fingerprint. Pass a meaningful key when known, such as `settings-users|add-user|no-op`; otherwise the script derives one from kind/route/category/title.

Dedupe policy: before creating a new issue, the script searches open `source:qa` issues for the fingerprint. If a match exists, it comments with the new evidence and returns the existing issue number instead of creating a duplicate Ready card.

## Filing bugs to GitHub (mandatory for every `[b]` cell + every regression red)

The board column, triage command and carve-out are in the section above.

**For each bug** (regression red OR explore `[b]`), do this immediately on
detection (do NOT batch at end of iter):

1. **Write the issue body** to a temp file, e.g.
   `/tmp/factory-qa-iter-${N}-bug-${slug}.md`, in the ticket format of
   `.claude/skills/factory-board/references/writing-standard.md` § 3 — enough
   context for a future headless session to fix it without rediscovery. The
   filer refuses a body that misses a section:
   - `## Problem` — 1–3 sentences: what is wrong and where.
   - `## Context` — `- **Where:** <page>, \`<route>\``, then lettered steps one per
     line (`  - a. Log in as the QA bot`, including login state), `- **Who:**`, and
     the screenshot embedded by a raw URL pinned to a commit.
   - `## Evidence` — the folded 12-row table (Error + stack · Request / trace ID ·
     Sentry · PostHog replay · Logs · Screenshots · HAR / API sample · Env + release ·
     First / last seen · Users affected · Steps · Expected / actual). Expected cites
     `docs/SPEC.md`, `DESIGN.md`, or product intent. A row you could not capture says
     `n/a — <why>`.
   - `## Fix` — first-suspect `file:line` and the intended change in 1–3 lines.
   - `## Acceptance Criteria` — `- [ ]` checklist: user-visible fix + regression
     coverage + Factory QA rerun.
   - `## Risk` — 🟢/🟡/🔴 + one line.
   The owner goes in `--suggested-skill` (`factory-build` for implementation,
   `ui-refine-loop` for a UI ticket a human runs, `factory-qa` for harness/test-only,
   `factory-review` for release-readiness), the dedupe key in `--fingerprint`
   (`<slug>|<test-case>|<failure-signature>`).

2. **File the issue + auto-promote to Ready:**
   ```bash
   ISSUE_N=$(scripts/factory-qa-file-bug.sh \
     --title "<one-line title>" \
     --body-file /tmp/factory-qa-iter-${N}-bug-${slug}.md \
     --kind bug \
     --priority high \
     --category functional \
     --area "<area>" \
     --route "<route>" \
     --spec "e2e/paths/<slug>.spec.ts" \
     --iter "$N" \
     --fingerprint "<slug>|<tc>|<failure-signature>" \
     --suggested-skill factory-build)
   ```
   The issue title will be board-readable, for example `🐛 [bug] imports: CSV upload fails after submit`, and the labels will include `bug`, `source:qa`, `priority:<high|medium|low>`, optional `area:<area>`, optional `qa:<category>`, and optional `skill:<owner>`. The script validates required body sections and dedupes by fingerprint: if the same open `source:qa` issue already exists, it comments with the new evidence and returns the existing issue number instead of creating a duplicate card.

   The script prints the new issue number on stdout and drops the issue card
   in the `Bug` column of the resolved **Factory QA** project (see
   `../SKILL.md` → "Project resolution"). Capture `$ISSUE_N` and reference it
   everywhere downstream:
   - In `queue.md` line: `[b] /foo → BUG-N.M → #${ISSUE_N} (iter:N)`
   - In `iteration-N.md` Section 3 YAML: `gh_issue: ${ISSUE_N}`
   - In any fix commit: `🐛 [fix] <area>: …` with `Closes #${ISSUE_N}` in the body

3. **If the script exits non-zero:**
   - Exit 64/66/70: bad arguments — log a `loop-internal` failure to
     `iteration-N.md` Section 1 and continue (do NOT halt the iter).
   - Exit 71: issue created but project-board promote failed — capture the
     printed issue number anyway, log "issue #N filed but not in Ready —
     manual move required" in `iteration-N.md`, continue.
   - Other non-zero: GH API failure. Log the bug to `iteration-N.md` Section
     3 with `gh_issue: PENDING` and continue. The orchestrator's next iter
     will not retry — this is a one-shot best-effort and the `iteration-N.md`
     entry is the durable record.

**Priority guidance for the `--priority` flag:**
- `high` — site-down, login broken, money corruption, data loss, critical feature broken, critical-path spec blocked, RBAC/security leak.
- `medium` — feature degraded, important edge case fails, a11y/i18n issue that affects real usage.
- `low` — cosmetic, copy, low-impact polish, documentation/testability cleanup.

If unsure between two tiers, pick the **higher** priority. The human can
re-label later via `gh issue edit`.
