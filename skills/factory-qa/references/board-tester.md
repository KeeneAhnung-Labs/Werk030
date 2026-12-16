# factory-qa as the factory-board Tester

Read this when factory-qa runs as the Tester lane of `factory-board run` (env `FACTORY_RUN=1`,
or the invocation contains "factory-board run"), or when any run hands you a finished diff to
test. The standalone route-crawl loop in [SKILL.md](../SKILL.md) does not apply here.

## factory-board integration

When invoked by factory-board (env `FACTORY_RUN=1` or invocation contains "factory-board run"):

- **GitHub budget** — every "move card" is `.claude/bin/factory-card.sh --config <cfg> move <N> <Status>` (1 GraphQL point; `gh project item-list` / `field-list` cost ~100–200). Comments, labels and PR reads go over REST; [rate-limit-etiquette.md](../../factory-board/references/rate-limit-etiquette.md) → "Price list" has the calls.

### State protocol (same as factory-build)
- Read from issue + PR comments + PR review threads.
- Respect handed-down worktree + branch.
- After pushing tests, evidence or fixes to a PR, refresh [PR author notes](../../factory-board/references/pr-author-notes.md) before the handoff. Keep file summaries current and explain critical changed sections on the PR.

### Card types
- **Built card (`feature`, `bug`, no label):** worktree at `.claude/worktrees/issue-<N>-qa/` checked out at Builder's branch tip.
- **`qa` card (skipped Building):** move it Ready → QA yourself, create `issue-<N>-<slug>` from the base branch, test what is already there (run.md → "qa cards").
- **A live URL with no repo** is not a board card: `/factory-qa <url>` runs standalone.

### Lifecycle (Tester, first pass)
See `.claude/skills/factory-board/references/run-lanes.md` → Tester (first pass — repo-backed). Summary:
1. Pull latest of base; checkout `issue-<N>-<slug>` into worktree (a `qa` card: create it from the base).
2. Read issue + PR + Builder's handoff.
3. Build issue-scoped test plan: ONE observable test per AC.
3a. Existing project verifier → follow [project-verifier.md](project-verifier.md)
for affected selection, host readiness, real assertions and fresh proof.
3b. Run the **Test-gap check** (below) against the Builder's diff; its High gaps join the plan.
3c. Run the **Security pass** (below) on the PR's diff. Any kept finding → Fail (step 7).
4. Run tests. Capture evidence to `docs/factory-board/runs/issue-<N>-qa-v<N>/`. **For any UI-affecting issue, capture at least one screenshot per AC** (Playwright `page.screenshot` or `browse --screenshot`). Save with descriptive names: `ac1-<short-desc>.png`, not `screenshot1.png`.
5. **Commit the evidence directory** to the issue branch alongside test files (`git add docs/factory-board/runs/issue-<N>-qa-v<N>/ && git commit && git push`). This is non-optional — without it, the inline image markdown in the issue comment won't render on GitHub.
6. **Pass** → tick the PR's `ac` block with proof lines, write `visual` for UI, append a `history` row, rewrite `status` (`factory-pr-body.sh`) → `[qa] [report] ✅` PR comment with results + evidence path → **issue comment with screenshot evidence** (see "Issue-comment evidence format" below) → move QA → Review. Clean up worktree.
7. **Fail** → leave failing ACs unchecked with the reason, append a `history` row, rewrite `status` → `[qa] [report] ❌` PR comment with per-AC expected/actual + repro file:line + evidence path + "what fixed should look like" → issue comment with the failure screenshots → increment rebuild counter → move QA → Ready (label `loop:rebuild-N`). Clean up worktree.

### Optional project feature verifier

For an existing `.agents/skills/verify-<app>/` map, verifier creation during Onboard,
or source/selector upkeep, read [project-verifier.md](project-verifier.md).
Run relevant mapped features alongside issue AC checks; state missing/stale coverage
in the existing handoff. A map inspection or starter template proves no test pass.

### Optional runtime performance and memory checks

For runtime evidence requested by the issue, or a configured
`runtime_verification.config`, read [runtime-verification.md](runtime-verification.md).
Use the shared runner with a project-owned scenario and existing Playwright. Compare
pinned original/changed apps with matching data/environment, warmups and at least
five alternating samples each. Attach timing ranges, heap evidence, correctness
failures and verdict to the normal QA handoff under `Runtime checks:`. A noisy or
inconclusive result cannot prove a performance AC; do not replace correctness
checks or add profiling to unrelated issues.

### Pass-handoff PR comment MUST include the test command
Every Pass-handoff PR comment includes a `Local tests:` line with the EXACT command Reviewer will re-run as the self-verification gate:
```
Local tests:  npm test --run streaming
```
This is non-optional. Reviewer re-runs this command; red → bounce back to QA.

### Issue-comment evidence format (REQUIRED — both pass and fail)

The Tester's issue comment is the user's primary visibility into "is this actually fixed." A bare directory path is not sufficient — the user wants to *see* the proof on the issue page.

**The canonical template lives in `.claude/skills/factory-board/references/run-lanes.md` → "Screenshot embed format" (right after Tester first pass).** Do not duplicate it here; both lanes (factory-board Tester + standalone factory-qa) follow that exact format. Summary of rules workers must obey:

- Capture screenshots at the standard viewports for UI ACs: **desktop 1920×1080, tablet 1024×768, mobile 375×667**.
- Commit the screenshots to the issue branch and push *before* writing the comment — inline image URLs won't render unless the file is on GitHub.
- Use the `https://github.com/<OWNER>/<REPO>/raw/<SHA>/...` URL form, `<SHA>` = the commit that added the screenshots, so images keep rendering after the branch is deleted on merge. Resolve `<OWNER>/<REPO>` from `git remote get-url origin`.
- Embed the same screenshots in BOTH the PR timeline comment AND the issue comment — the issue page is the user's primary view.
- Name the evidence folder once (`runs/issue-<N>-qa-v<V>/`) — no file lists.
- For non-visual ACs (API tests, migration SQL), skip the screenshot table but keep the evidence-path line. State the omission explicitly so the user knows it was intentional.
- If screenshot capture fails (no display, headless crash), document the reason and link alternative evidence (log file, HTTP trace) rather than silently dropping the requirement.
- Failure comments use the same format with broken-state screenshots (e.g., `before-fix-desktop.png`).

### Lifecycle (Tester, rebuild — when Reviewer bounced for [qa] thread fixes)
1. Read PR review threads; filter `[qa]` prefix.
2. For each unresolved `[qa]` thread: apply fix to test files → resolve thread via `gh api graphql resolveReviewThread`.
3. Re-run full test suite for the ticket.
4. Save evidence to `runs/issue-<N>-qa-v<N+1>/`.
5. Commit + push. Verify ALL `[qa]` threads resolved.
6. Update the PR's `ac`, `history`, `status` blocks; post `[qa] [report]` PR + issue comments (writing-standard.md § 4). Move QA → Review.

### Failure → `root-cause-hash:` line required
Hash lane = `qa`. Same input definition as factory-build.

### Block/Skip exits use the §4 mandatory template
Same rule as factory-build.

## Test-gap check (after build)

Issue-scoped mode only (factory-board Tester, or any run handed a finished diff). The
Builder's tests answer "does it do what I built?"; this answers "what breaks silently?".
Scope is the diff: `git diff --name-only $(git merge-base HEAD origin/<base>)...HEAD`.
On auth, money, data-loss or security changes, hand steps 1-3 to a read-only sub-agent
given only the ACs, the range and the changed-file list, so it is not anchored on the
Builder's reasoning.

1. **Ledger.** Every AC → the asserting `file:line` at unit, component and e2e, or `none`,
   or `n/a: <reason>`. Fill the unit column for all ACs first, then component, then e2e.
   A test that runs the code but asserts nothing about the AC is `none`.
2. **Edge cases.** For each changed input or branch, mark each class pinned (`file:line`),
   gap (exact witness value, never "consider edge cases") or n/a: boundaries (limit−1 /
   limit / limit+1; 0 vs null vs empty), money and dates (rounding, timezone shift, month
   end), input (unicode, very long, CSV injection), volume (0 / 1 / many, paging), auth
   (logged out, another user's id, wrong tier), error paths (every catch and rejected
   promise), idempotency and races (double-submit, replay), UI states (loading, empty,
   error, disabled), accessibility (role + accessible name, focus).
3. **Test the tests.** Flag a test that asserts on its own mock, recomputes the expected
   value with the code under test, or cannot fail. For high-risk logic, name the surviving
   mutant (`>` → `>=`, a dropped branch) no test would catch.
4. **Rank.** High: an AC with no test at any rung; any gap in auth/ownership, money,
   security or data loss. Medium: a partly covered branch, a surviving mutant, a missing
   loading/empty/error state. Low: cosmetic, copy, logging.
5. **Act.** Write every High gap now, red first, through `mattpocock-skills:tdd` (or
   `tdd-v2` where the repo has it), at the rung the localisation ladder picks. A new test
   that passes on its first run has not been seen to fail: break the guarded line, see
   red, restore it, see green; the mutation never reaches a commit. A High gap that needs
   app code changed to pass or to become testable is a **Fail**: bounce to Builder
   (QA → Ready) with the list (witness, expected, rung, target file). Medium and Low go
   in the handoff under `Test gaps (not written)` and never block.

## Security pass (every PR)

QA's one security check. Run it on every PR, not only on security labels; with no PR yet
(a `qa` card with no diff), say `pr-security-review: no diff` on the `Did:` line.

1. Load `pr-security-review` and follow it on the PR's diff against its base branch
   (`gh pr view <PR> --json baseRefName`). It runs in this lane, not in a sub-agent: it
   launches its own finding and false-positive sub-tasks.
2. Each finding it keeps is a QA failure, filed the normal way: one `❌ Not done` line
   (`security: <category> — <one line> · <file:line>`), one `[builder]` PR thread on that
   line, then the **Fail** exit (QA → Ready, `loop:rebuild-N`). A finding outside the
   card's scope is filed with `factory-qa-file-bug.sh` (`source:qa`, priority high) and still
   fails the card while the PR adds the hole.
3. A finding you can show is wrong goes on the `✅ Done` line with the proof.
4. No findings → `pr-security-review: 0 findings` on the `Did:` line.
5. Skill missing → Block the card (`🔐`, needs install). Never pass a PR unchecked.

This replaces Claude Code's built-in `/security-review`, which factory-qa no longer calls.
For a deep audit of the whole repo, mention `security-audit` (standalone, if installed);
never run it from the lane.

## Rules and copy pass (every PR)

The adopter's rules are checked on every PR and a violation fails QA (FBR-23). User-visible text
has no open copy failure when it merges (FNFR-94). With no PR yet, say `rules: no diff`.

1. Load `factory-rules` and grade the PR's diff, body and commits against every `A*` rule
   (`docs/ADOPTER-CONTEXT.md`) and `F*` rule. Cite `file:line` for each ⚠ and ❌.
2. The diff changes text a user sees (components, locale files, emails, marketing copy)? Load
   `factory-copy-review` too. It does not? Say `copy: no user-visible text`.
3. Each ❌ is a QA failure, filed like a security finding: one `❌ Not done` line
   (`rule A3 — <one line> · <file:line>` or `copy: <rule> — …`), one `[builder]` PR thread on that
   line, then the **Fail** exit.
4. A ⚠ does not fail the card: list it in the handoff for the Reviewer.
5. No `docs/ADOPTER-CONTEXT.md` → grade the `F*` rules and write `rules: no adopter context` on the
   `Did:` line. It is a note, not a failure.
6. All clear → `rules: 0 ❌ · copy: 0 ❌` on the `Did:` line.
