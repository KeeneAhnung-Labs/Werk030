# factory-board run — lane lifecycles

Part of the run contract in [run.md](run.md): the per-card lifecycle each lane follows on both backends.
Board and branch rules, the PR description template and the commenting cadence are in run.md; halt
gates and the rebase pass are in [run-halts.md](run-halts.md).

## Lane lifecycles (per card)

### Builder pre-flight (before ANY card goes Ready → Building)

Two agents must never build the same thing, and nothing already on the base branch gets built
twice. So before a Builder starts, a **fresh, cheap sub-agent** (no code, no worktree) checks the
card. Workflow backend: the wave's `Pre-flight` phase does it, one agent per batch of up to 5 Ready
cards, before `runLane('build')`. Legacy `claude-p` backend: the Builder runs it as step 0 below,
in a sub-agent, before touching a worktree.

```
[ ] source .claude/bin/factory-gh-guard.sh; factory_gh_guard_check 200
[ ] build the in-flight list: .claude/bin/factory-card.sh --config <cfg> items (one call) → [{number,title,status}] for
    Building / QA / Review / Ready cards; save it to a temp file
[ ] bash .claude/bin/factory-preflight.sh --repo <owner/name> --issues <N[,M…]> \
         --inflight <file> [--files <paths you expect to touch>]
[ ] judge each card: the script's verdict, then its `candidates` (near-misses) semantically
[ ] act on the outcome below, then return one verdict per card
```

The script asks four questions and the agent adds a fifth; the agent owns the judgement:

| # | Question | Mechanical signal (script) | Agent adds |
|---|---|---|---|
| 1 | Already done? | merged PR closes `#N`; merged PR / closed issue with the same `fingerprint:` or title | a merged PR that delivers the same behaviour under other words |
| 2 | Already in progress? | open PR on another branch closes `#N` or has the same title; a card in Building/QA/Review (or a lower-numbered Ready peer) with the same title | same feature, different words — not merely the same files |
| 3 | File overlap? | open PR touches files the card names; a lower-numbered card in the same `--issues` batch names the same files | expected files from reading the issue (`--files`); the same overlap with a Ready peer in another batch |
| 4 | Unclear? | no `## Acceptance Criteria` bullets | AC that contradicts the current code (cite `file:line`) |
| 5 | Too big? | — | likely over ~400 changed lines (`merge_policy.auto_max_lines`; lockfiles, generated, snapshots, migration SQL excluded) or spans many areas (UI + API + DB + jobs …) — lint.md criterion 15 |

**Two Ready cards that overlap each other, neither with an open PR, go one at a time.** The
lower-numbered card proceeds; only the other is sequenced, with `blocked-by: #<lower>`, and the
wave-start sweep frees it once the lower one closes. Sequencing each against the other leaves
both with nothing to wait on and neither built — the same deadlock comes back every wave.

The agent may turn a `proceed` into a `hold` on evidence. It may turn a mechanical `hold` into
`proceed` only by naming why the match is a different feature. Its own branch's PR
(`issue-<N>-*`) is the card coming back, never its own duplicate.

**Outcomes — never drop a card silently:**

| Verdict | Action | Block template (`block-template.md`) |
|---|---|---|
| `proceed` | nothing; the Builder starts | — |
| `hold` — done | move card to Blocked | `👯` · names the merged PR / closed issue · Owner: owner (close as duplicate) · `blocked-by: -` |
| `hold` — in progress | move card to Blocked | `👯` · names the open PR / card · `blocked-by: <the issue that PR or card closes>` — the sweep returns it when that closes, and pre-flight then finds it done |
| `hold` — unclear | move card to Blocked | `❓` · the missing AC or the contradiction with `file:line` · `blocked-by: -` |
| `hold` — too big | move card to Blocked | `❓` · "too big — likely over <cap> changed lines / spans <areas>" · suggests splitting with `/to-tickets` into vertical slices, each under the cap · `blocked-by: -` |
| `sequence` — `blockedBy` non-empty | move card to Blocked | `⏳` · the overlapping PR and files · `blocked-by: <blockedBy>` — the wave-start sweep frees it |
| `sequence` — `blockedBy` empty | proceed (card stays Ready, return column `Ready`), comment `⚠️ expected conflict with PR #<P> on <files> — the merge gate will rebase` | — |
| `halted` | script exit 79: required evidence unavailable; leave the card untouched, stop this run, resume explicitly after recovery | — |

A card the pre-flight agent returns no verdict for is treated as `skipped` (a verdict, not a
column), never built unchecked. `qa` cards are not pre-flighted: nothing is built.

### Builder (first pass)

0. Legacy backend only: run the Builder pre-flight above in a sub-agent. Anything but `proceed`
   (or a conflict-note `sequence`) → do what its row says, release the claim, exit.
1. Create worktree `.claude/worktrees/issue-<N>-build/` off `config.base_branch`.
2. Create branch `issue-<N>-<slug>` from `config.base_branch` — unless one already exists
   (the card came back from Building after a stopped run): then check it out, keep its
   commits and open PR, and continue from where it stopped.
3. Read issue body + ALL comments + PROJECT.md.
3b. Touches a third-party API/SDK, an upgrade, or auth/billing? Read the current official docs
    for the installed version first (factory-build → "Docs before outside-tool code").
3c. **Rules check:** load `factory-rules` and read the repo's `docs/ADOPTER-CONTEXT.md`. The plan would break a rule → do not
    build it: move the card to Blocked `❓`, naming the rule and what a person has to decide.
4. Implement smallest safe change covering ACs, under the PR size cap
   (`merge_policy.auto_max_lines`, default 400 changed lines). Growing past it mid-build → stop,
   push what you have, propose the split (vertical slices via `/to-tickets`) in a PR comment and
   move the card to Blocked `❓` — never push on past the cap (factory-build → "Keep each PR small").
5. Commit + push (always). Commits follow writing-standard.md § 1 (`✨ [feat] chat: stream replies` + short bullets).
6. Open draft PR linked to the issue with the PR description template (title in commit-subject format, every block filled).
7. Follow [PR author notes](pr-author-notes.md), then post the `[builder] [report]` PR comment (see "Commenting cadence").
8. Post a short status comment on the issue with the PR URL.
9. Clean up worktree. Keep branch + PR open.
10. Move card Building → QA.

### Builder (rebuild)

1. Worktree as above.
2. Read PR review threads on this branch's PR; filter `[builder]` prefix.
3. For each unresolved `[builder]` thread: read file:line + suggested fix, apply, resolve thread via graphql mutation.
4. Address any new failure feedback from Tester's latest `❌` comment.
   (A Reviewer bounce reaches you as those same `[builder]` threads, listed in the latest `<!-- factory-review:report -->` comment. A finding the Reviewer re-opened as `not fixed` was resolved without a fix last time — fix the code, not just the thread.)
5. Check the new changes against `factory-rules`, then commit + push to same branch.
6. Verify ALL `[builder]` threads are resolved. If not, return to step 3.
7. Refresh [PR author notes](pr-author-notes.md), rewrite `status`, `solution`, `history` blocks; post `[builder] [report]` PR + issue comments. Move Building → QA. Clean up worktree.

### Tester (first pass — repo-backed)

1. Pull latest of base; checkout `issue-<N>-<slug>` into worktree `.claude/worktrees/issue-<N>-qa/`.
   A `qa` card has no branch yet: move it Ready → QA, then create the branch from the base.
2. `target.url` set → health-check it first. Unhealthy → Block.
3. Read issue + PR + Builder's handoff comment.
4. Build issue-scoped test plan: one observable test per AC.
4a. Existing project verifier → follow `../../factory-qa/references/project-verifier.md`
for affected feature selection, actual host readiness and new run-owned proof.
Record uncovered/stale optional coverage alongside ordinary issue AC checks.
4b. **Test-gap check** (factory-qa `references/board-tester.md` → "Test-gap check (after build)"): map every AC to unit / component / e2e tests, hunt edge cases, write the High gaps red-first. A High gap that needs app code changed → Fail (step 7) with the gap list. Medium/Low go in the handoff under `Test gaps (not written)`.
4c. **Security pass** (factory-qa `references/board-tester.md` → "Security pass (every PR)"): run `pr-security-review` on the PR's diff against its base. Each kept finding is a failing check → Fail (step 7) with a `[builder]` thread on its file:line. Skill missing → Block.
4d. **Rules and copy pass** (factory-qa `references/board-tester.md` → "Rules and copy pass (every PR)"): grade the diff with `factory-rules`, and with `factory-copy-review` when it changes text a user sees. Each ❌ is a failing check → Fail (step 7) with a `[builder]` thread on its file:line.
5. Run the tests. Capture evidence to `docs/factory-board/runs/issue-<N>-qa-v<N>/`. For UI/visual ACs, capture screenshots at the standard viewports (1920×1080 desktop, 1024×768 tablet, 375×667 mobile). Commit the screenshots to the issue branch BEFORE writing the comment (the markdown image URLs depend on the files being present on the branch).
6. **Pass** → commit test files + screenshots to same branch + push → tick the `ac` block with proof lines, write `visual` for UI, append a `history` row, rewrite `status` → `[qa] [report] ✅` PR comment with results + evidence path **+ inline screenshot embeds** (see "Screenshot embed format" below) → issue comment with the SAME inline screenshot embeds → move card QA → Review. Clean up worktree.
7. **Fail** → leave failing ACs unchecked with the reason, append a `history` row, rewrite `status` → `[qa] [report] ❌` PR comment with per-AC expected/actual + repro file:line + evidence path + "what fixed should look like" **+ inline screenshot embeds of the broken state** → issue comment with the same inline screenshots (showing what's wrong) → increment rebuild counter → move card QA → Ready (label `loop:rebuild-N`). Clean up worktree.

#### Screenshot embed format (on every QA exit)

Inline screenshots in the GitHub comment using raw-URL markdown so they render directly on the issue/PR page without anyone having to clone the repo:

```markdown
| Viewport | Screenshot |
|---|---|
| Desktop 1920×1080 | ![desktop](https://github.com/<OWNER>/<REPO>/raw/<SHA>/docs/factory-board/runs/issue-<N>-qa-v<V>/desktop.png) |
| Tablet 1024×768  | ![tablet](https://github.com/<OWNER>/<REPO>/raw/<SHA>/docs/factory-board/runs/issue-<N>-qa-v<V>/tablet.png) |
| Mobile 375×667   | ![mobile](https://github.com/<OWNER>/<REPO>/raw/<SHA>/docs/factory-board/runs/issue-<N>-qa-v<V>/mobile.png) |
```

Substitution rules:
- `<OWNER>/<REPO>` — read from `git remote get-url origin` (parse owner/name).
- `<SHA>` — the commit that added the screenshots (`git rev-parse HEAD` right after committing them), never a branch name: the branch is deleted on merge and a branch URL breaks. Push before you post.
- `<N>` and `<V>` — issue number + QA version (`v1`, `v2`, ...).
- File names — keep them stable and descriptive (`desktop.png`, `tablet.png`, `mobile.png`, or `before-fix-desktop.png` / `after-fix-desktop.png` for rebuild-pass cases).

For non-visual ACs (API tests, migration SQL, etc.), skip the screenshot block but keep the evidence-path line. Tests output (logs, REPORT.md) still goes in the evidence folder.

If a screenshot file is >5MB, downscale to ≤1920px wide before committing; GitHub's image rendering chokes on huge images.

### Tester (rebuild — when Reviewer bounced for `[qa]` thread fixes)

1. Worktree as above.
2. Read PR review threads; filter `[qa]` prefix.
3. For each unresolved `[qa]` thread: apply fix to test files, resolve thread.
4. Re-run full test suite for the ticket.
5. Save evidence to `runs/issue-<N>-qa-v<N+1>/`.
6. Commit + push. Verify ALL `[qa]` threads are resolved.
7. Update `ac`, `history`, `status`; post `[qa] [report]` PR + issue comments. Move QA → Review. Clean up worktree.

### Reviewer

1. Worktree `.claude/worktrees/issue-<N>-review/` from current state of `issue-<N>-<slug>`.
2. **Gate 1** — scan PR threads and their replies. [PR author notes](pr-author-notes.md)
   alone are explanations, not findings. Human questions or change requests in those
   threads still follow the normal review/blocking flow; the marker exempts no replies.
   Never auto-resolve them or bypass GitHub's conversation-resolution requirements.
   If ANY unresolved finding:
   - `[builder]` open → comment, move card Review → Ready.
   - `[qa]` open → comment, move card Review → QA.
   - Both open → bounce to whichever is older; the other gets picked up later.
   - Clean up worktree, exit.
3. Read the issue ACs and the raw diff (code + test files) FIRST and write 2–4 hypotheses of your own — what must hold, where it would break. Only then read the PR description, the `[builder] [report]` comment and Tester's handoff, and check each claim like a hypothesis. Spot-check Tester's evidence (one screenshot at least), read CLAUDE.md / AGENTS.md.
3b. **Prior-report check (review remembers).** Load the last Reviewer report on this PR as `prior_report`. One call:
   ```
   gh pr view <PR> --json comments \
     --jq '[.comments[] | select(.body | contains("<!-- factory-review:report -->"))] | last | {url, body} // {}'
   ```
   - Empty → first review of this card. Skip to step 4; behave exactly as before.
   - Non-empty → the card was bounced and rebuilt. **Round 1** walks every finding in `prior_report` and marks each one `fixed` / `not fixed` / `no longer applies` (code it pointed at is gone or the AC changed), citing the file:line that proves it. A resolved thread is not proof — check the code.
   - Any `not fixed` → bounce again now: re-open one thread per unfixed finding with its original prefix (`[builder]` → Ready, `[qa]` → QA, both → `[builder]` first), `loop:rebuild-N`, and update the Reviewer report: those rows go to `❌ not fixed`. Skip the fresh pass; it would review code that is about to change.
   - An unfixed **Over-engineering** finding alone does not bounce; carry it into the new report's Findings.
   - All `fixed` / `no longer applies` → continue to step 4 for a fresh pass. Do not re-raise a prior finding marked `no longer applies`.
4. Review the code (logic, conventions). Review the tests (right thing tested? testable assertions? meaningful coverage?). Grade the diff against `factory-rules`: a ❌ is a blocking finding, whatever QA reported.
5. **Reviewer-side test rerun** (always — closes the Tester self-verification gap):
   - Pull `issue-<N>-<slug>` into the review worktree.
   - Re-run the test command Tester used (recorded in Tester's PR handoff comment as `Local tests:` line).
   - Tests green → continue to step 6.
   - Tests red → open new `[qa]`-prefixed PR thread quoting the failure output, move card Review → QA with `loop:rebuild-N`, exit. Tester wrote a broken suite; QA owns the fix.
6. **Adversarial mode** (per `truth_gate`): when triggered, spawn 2 sub-agents in parallel:
   - **Code-grounder** — verify cited file:line still exists and matches claims.
   - **Historian** — `git blame` the changed lines, check for ADRs / prior incidents.
   - **Budget cap: each sub-agent ≤50 gh calls.** Prefer local `git blame` / `git log` over `gh api graphql`. If a sub-agent needs >50 calls to reach confidence, it returns `confidence: "insufficient_data"` and the Reviewer flags the card as 🛡 truth-check inconclusive instead of burning the shared quota. See `rate-limit-etiquette.md`.
   - **Brief:** use the fixed sub-agent brief in factory-review → "Adversarial mode" verbatim. Never write your own. It states that Over-engineering is Should fix, never Blocker on its own, and never lowers confidence.
   - Aggregate into a confidence score (0-100). Compare against `config.truth_threshold` (default 70).
   - **Below threshold** — Reviewer MUST NOT approve. Open a `[reviewer]`-prefixed PR thread quoting the lowest-confidence sub-agent finding, write the full Block template comment (see §4 Block/Skip), move card Review → Blocked with reason tag 🛡 truth-check failed (confidence X/100). The card stays Blocked until human review; the bot's "Why I cannot decide" line names the specific sub-agent finding it could not confirm.
   - **Above threshold** — continue to step 7.
   - **No Reproducer needed** — Tester's tests were re-run in step 5.
7. Decide per finding. First re-apply the Over-engineering rule to every collected finding, whatever a sub-agent wrote: Should fix, never Blocker, never on its own a bounce or block. Then:
   - **No findings (Over-engineering aside) + threads clean + truth ≥ threshold + tests green** → run the **merge protocol** below. Do not move the card to Done any other way.
   - **Over-engineering only** (from `ponytail:ponytail-review`, see factory-review step 3) → list it in the report, open no thread, and carry on to the merge decision; it never bounces a card alone. When the card bounces for another finding anyway, open a `[builder]` thread for each Over-engineering finding too, so the rebuild trims it.
   - **Code-side new finding** → open new `[builder]`-prefixed PR thread, comment, move card Review → Ready (label `loop:rebuild-N`).
   - **Test-side new finding** → open new `[qa]`-prefixed PR thread, comment, move card Review → QA (label `loop:rebuild-N`).
   - **CI-budget block (💳)** — if remote CI jobs `failed_to_start` due to `Actions budget` AND `config.auto_merge_on_ci_budget_block` is true AND local-evidence is strong (truth ≥ threshold, Tester suite green on rerun in step 5, all `[builder]`/`[qa]` threads clean) → **squash-merge anyway** on local evidence; do NOT move to Blocked. Write the PR's `redcheck` block (`> [!WARNING]` · `🔴 Merged with a failing check: <check> · CI budget block`) and a `[reviewer] [report] ✅ merged · CI-budget bypass` comment on the PR and the issue citing: (a) the failed CI run ID, (b) the Tester pass-count, (c) the truth-gate score. Reason: CI failure-to-start ≠ test failure; with strong local evidence, parking the card wastes pipeline time. This bypass is ONLY for `💳` — never for `🛡` truth-fail, `🔐` missing creds, or `🧑` human-only decisions.
   - **Human-gate / Blocker finding (destructive schema, API contract, money, auth, live-DB migration) / rebuild cap hit (config.rebuild_cap)** → write the full Block template (see §4), move card Review → Blocked. A clean PR that only *touches* money, auth or schema is not a blocker — run the merge protocol; the gate's `merge_policy` routes it to a human (exit 7 → 🙋 Blocked).
8. Write the **Reviewer report** on every exit from step 3b on — bounce, block, human gate, merge (a Gate 1 thread bounce reviews nothing and writes none). It is ONE comment per PR, **edited in place** each round: find it by the marker (step 3b's lookup, plus `.url` — the number after `#issuecomment-` is its id) and `gh api -X PATCH repos/<owner>/<repo>/issues/comments/<id> -F body=@<file>`; post a new comment only when none exists. It is what step 3b reads next time, so the first line is the stable marker and every finding keeps its id (writing-standard.md § 4):

   ```
   <!-- factory-review:report -->
   [reviewer] [report] ❌ bounced · round 2
   Did: checked R1–R2 against the code; fresh pass skipped (R2 open)
   ✅ Done: R1 fixed `src/api/stream.ts:54`
   ❌ Not done: R2 not fixed `e2e/streaming/ttfb.spec.ts:18`
   Next: builder

   | ID | Owner | Class | Where | Finding | Status |
   |---|---|---|---|---|---|
   | R1 | builder | Bug | `src/api/stream.ts:54` | <one line> | ✅ fixed |
   | R2 | qa | Verification miss | `e2e/streaming/ttfb.spec.ts:18` | <one line> | ❌ not fixed |
   | R3 | builder | Over-engineering | `src/api/retry.ts:1` | <what it builds → smaller thing> (should fix, not blocking) | open |
   ```
   Status words in the header: `merge-ready` · `bounced` · `blocked` · `human-gated` · `merged`. Keep every row across rounds; update its Status (`open` · `✅ fixed` · `❌ not fixed` · `no longer applies`). New findings take the next free id. Every finding names its class — Gap / Bug / Verification miss / Scope drift / Over-engineering (factory-review → "Classify findings"); a checked hypothesis that held is not a finding, it goes on the `✅ Done` line.
9. Clean up worktree.

### Spec agent

A `lane:spec` card runs this lane alone. It files issues only: no worktree, no branch, no PR and
no code, even where the general lane instructions mention them.

1. Read the request issue and ALL its comments.
2. Follow `factory-spec` for the split, the card format and the issues to file. New cards go to Backlog.
3. Exit: cards proposed → request card to Blocked with the 🙋 template (a person approves the
   cards), status `human-gate`. Request too vague → Blocked with `❓`, status `blocked`.

### Launch agent

A `lane:launch` card runs this lane alone. It writes drafts only: no worktree, no branch, no PR,
and nothing is published.

1. Read the merged PR and its linked issues.
2. Follow `factory-launch` and file its one marketing issue.
3. Exit: drafts filed → card to Blocked with the 🙋 template (marketing reviews and publishes),
   status `human-gate`. No user-facing description in the PR → Blocked with `❓`, status `blocked`.

### Merge protocol (Reviewer only)

Builder opens every PR as a **draft**, and GitHub will not merge a draft: `gh pr merge --auto`
on a draft queues forever and never fires. A run that skipped this step produced two
substantial builds and landed **zero commits on `main` in six hours**. The Reviewer must
walk these steps in order, and the card **must not reach Done until the merge is confirmed
on the base branch**.

```
1. Mark ready      gh pr ready <PR>                     # idempotent; no-op if already ready
2. Merge through the gate (step 5), pinned to the reviewed head — never a bare
   `gh pr merge`. The gate applies `merge_policy` (who merges; `default: "human"`
   keeps a person on every merge) and `migrations` (which databases the robot may
   migrate) itself; the Reviewer does not second-guess either, it routes the exit code.
3. Confirm the merge LANDED, do not trust the exit code:
     gh pr view <PR> --json state,mergeCommit -q '.state + " " + (.mergeCommit.oid // "none")'
     Expect: MERGED <sha>.  Then verify the sha is reachable from the base branch:
     git fetch origin <base> && git merge-base --is-ancestor <sha> origin/<base>
4. Only after step 3 passes: close the issue, move card Review → Done, rewrite `status` (`> [!TIP]` ✅ Merged) and append the `history` row, post the `[reviewer] [report] ✅ merged` comment
   citing the merge commit sha.
5. Merge through the gate, never with a bare `gh pr merge`. Record the head you
   reviewed when review passes, and hand it to the gate:
     HEAD=$(gh pr view <N> --json headRefOid -q .headRefOid)   # at the moment review passes
     bash .claude/bin/factory-merge-gate.sh --config <config> --pr <N> --expect-head "$HEAD" \
       --subject "<PR title>" --body-file <msg.md>
   <msg.md> = the PR's commit bullets, deduplicated, plus `Closes #<issue>` (writing-standard.md § 1).
   The gate takes the merge mutex, checks the PR head is still $HEAD, merges the CURRENT
   base into a scratch worktree at $HEAD, runs `config.verify_commands` (a failure is run
   again), verifies again if the base moved meanwhile, and only then squash-merges with
   `--match-head-commit $HEAD`. GitHub can't pin the base too, so turn on the branch rule
   "require branches to be up to date" where people also merge by hand. After a merge it runs `cleanup-wt --post-merge`
   when the `.claude/hooks/cleanup-wt.py` hook is installed (local only; a cleanup failure never changes the exit). Route by exit code:
     9 → verification-readiness: halt the run and preserve card, approval, claims, and worktree. Repair `config.verify_commands` with the project's real checks, then restart explicitly. Never bounce to Build, retry a rebase, or bypass the gate.
     0 → merged; continue to step 4
     2 → the branch no longer builds against the base: a verify command failed twice here and
          passes on the base alone → **rebase pass** (see [run-halts.md](run-halts.md) → The rebase pass)
     3 → GitHub refused after a green verify (branch protection, required check)
          → Blocked with the §4 template; this one really is a human's
     4 → another card holds the merge lock, or the base kept moving during verify → leave the card in Review, next wave retries
     5 → the base does not merge in cleanly → **rebase pass** (see [run-halts.md](run-halts.md) → The rebase pass)
     6 → the PR head is not the commit you reviewed (a push after review, or during
          verify). Your evidence is void: leave the card in Review with a `[reviewer]`
          comment naming both shas; the next wave reviews the new head
     7 → merge_policy: a human merges this one. Stdout carries one
          `human-gate: <money|auth|schema|infra|dependencies|guards|tests|size|default|policy>
          — <evidence>` line per hit. When `approval-request:` says `"second_person":true`,
          `done` counts only from someone who neither opened the PR nor wrote a commit in
          it: name that in `To unblock`. Card Review → **Blocked** with the 🙋 template: `Why blocked` names the
          category and evidence; `To unblock` = "[ ] review PR #<P> and merge it
          yourself" OR "[ ] comment `done` to approve — the next wave merges it";
          label `needs-you`, `blocked-by: -`. A human merge moves the card to Done the
          usual way; a `done` brings it back through `resume`, and the gate clears the
          policy hold only with a verified trusted approval of the current request.
     8 → 🙋 needs you. Stdout carries one `needs-you: <command>` line per human step
          (migration for an env outside `migrations.allowed_envs`, an allowed migrate
          command that failed, a `needs-you:` line in the PR body,
          `migrations.human_steps`, or a verify command that fails on the base without
          this PR: a person fixes the base, then comments `done`). Card Review → **Blocked** with the 🙋 template
          (block-template.md → "🙋 Needs you"), the commands copied verbatim into
          `To unblock`, label `needs-you` on issue and PR, `blocked-by: -`. When the
          human comments `done` after the current pinned request, the wave planner
          verifies their permission and the head before resuming Review. For exits
          7 and 8, copy the gate's `approval-request:` line into the canonical issue
          block; link it from the PR without duplicating the request.
   → do NOT leave a card in Review on exit 2, 3, 5, 7 or 8. A card left in Review is
     re-picked next tick and re-reviewed forever, which is the re-dispatch waste
     tracked in issue #10. Exits 4 and 6 are the exceptions: 4 simply queued, and
     6 needs a fresh review of a commit nobody has reviewed yet.
```

**Ordering invariant.** `Done` means "merged" — or closed as not planned on purpose, with a 🤷
comment (there is no Skipped column). If step 3 cannot be satisfied, the card goes to Blocked,
never Done. Anything that reads the board — status, halt gate, the
landed-work progress signal — depends on Done meaning the code is on the base branch.
