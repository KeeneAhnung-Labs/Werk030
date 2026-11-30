# Iteration report and close-out

Read this at Phase 3 of an iteration: the `iteration-N.md` template, the dashboard
render, the quality bar, staging and the mandatory close-out commit. Part of the
iteration worker contract in [iteration-preamble.md](iteration-preamble.md).

## Phase 3 — Report

**Write `docs/factory-qa/iter/iteration-N.md` with these sections:**

```markdown
# Iteration N — factory-qa

**Date:** YYYY-MM-DD
**Branch:** <branch>
**Base SHA:** <sha>
**Budget used:** <X>/5 cells, <Y> min wall-clock

## Section 1 — Regression

- Specs run: <K>
- Reds: <list with retry verdict per spec>
- Flakes: <list of [?] marks>
- Fixes applied: <list with commit SHAs>

## Section 2 — Explore (cells processed)

| Cell | Type | Result | Spec | Children pushed |
|------|------|--------|------|-----------------|
| /customers/:id (abc123) | detail-page | green | customer-detail.spec.ts | 4 |
| /customers/:id "Edit" button | modal | bug | customer-detail-edit-modal.spec.ts | 0 |
| ... | ... | ... | ... | ... |

## Section 3 — Bugs found

### B-N.M — <one-line title>

```yaml factory-qa-bug
id: B-N.M
gh_issue: 42                  # number printed by factory-qa-file-bug.sh
priority: high|medium|low
type: bug|feature|ux|tests|docs|tech-debt
category: functional|visual|network|console|i18n|a11y|data|testability|docs
status: open|fixed|deferred|escalated|false_positive
target_slug: <slug>
target_route: <route>
test_case: TC-X
title: <one-line bug title>
file: client/path/file.tsx:42
deferred_reason: <only if status: deferred>
```

If `gh_issue` is `PENDING`, the GH API call failed at file-time — that bug
exists ONLY in this iteration file and must be hand-filed by the human or
re-tried next iter.

**Repro:** click-by-click
**Expected:** ...
**Actual:** ...

## Section 4 — Fixes applied

| Bug | GH Issue | Commit | Re-test |
|-----|----------|--------|---------|
| B-N.1 | #42 | <sha> | green |

## Section 5 — Queue snapshot

- Before iter: <K> total / <K_open> [ ]
- After iter: <K2> total / <K2_open> [ ]
- Items moved: <X> [ ]→[x], <Y> [ ]→[b], <Z> [ ]→[!], <W> [ ]→[?]
- Children pushed: <N>

## Section 6 — Coverage snapshot

- Specs total: <S>
- Specs green: <Sg>
- Critical-path specs: <C> (all green? yes/no)

## Section 7 — Health score

0-100 weighted: Console / Functional / UX / Perf / A11y. (Same rubric as
prior iteration files.)

## Section 8 — Summary

Files touched, commits this iter (one-line each), notable findings.
```

**Regenerate the dashboard:**
```bash
npm run qa:report:render
```

**Quality bar (must stay green before commit):**
- `npm run lint`
- `npm run check`

**Stage explicitly (NEVER `git add .`):**
```bash
git add e2e/paths/<new-or-modified specs> \
        docs/factory-qa/iter/iteration-N.md \
        docs/factory-qa/queue.md \
        docs/factory-qa/report/QA-REPORT.md \
        docs/factory-qa/report/_ledger.json \
        docs/factory-qa/report/<slug>/  # if new screenshots
```

**Final commit (mandatory format — orchestrator parses):**
```
🧪 [test] factory-qa: iter N (X bugs, Y items, Z PRs opened)
```
where:
- `X` = total bugs found in this iter (regression + explore combined)
- `Y` = total cells popped from queue this iter (the "items processed")

STOP. Do NOT advance to a next iteration.
