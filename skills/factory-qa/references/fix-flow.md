# Fix flow — PRs, never direct-to-main (HARD RULE)

Read this before attempting any fix (a regression red or an explore `[b]`). Part of the
iteration worker contract in [iteration-preamble.md](iteration-preamble.md).

Workers MUST NOT auto-commit fixes to the active branch. The asymmetric
risk of an AI writing the spec AND the fix without human review is not
acceptable; a fix can silently disable a feature to make a wrong spec pass.

**For every fix attempted (regression OR explore `[b]`):**

1. **Classify the failure signal** before opening a fix branch:
   - **Objective fail signals** (auto-merge eligible if PR is small + green):
     `pageerror`, `console.error` (level=error), HTTP 5xx, TypeScript
     compile error, lint error, hard infra failure.
   - **Subjective fail signals** (NEVER auto-merge — human must approve):
     assertion mismatch ("expected X, got Y" where Y might be intentional),
     missing element by selector, copy/text mismatch, layout/UX issue.

2. **Open a fix branch off the active branch:**
   ```bash
   git switch -c fix/factory-qa-iter-${N}-${slug}-${ISSUE_N}
   ```

3. **Apply the minimal root-cause fix via TDD.** The failing spec is the
   red test. Make it green by changing the smallest amount of production
   code. Then re-run `npm run lint` + `npm run check` — must stay green.

4. **Commit + push + open PR:**
   ```bash
   git add -p   # stage only fix-relevant hunks
   git commit -m "🐛 [fix] <area>: <one-line bug summary>" -m "- <what changed>
   - <spec that proves it>
   Refs #${ISSUE_N}"
   git push -u origin HEAD
   gh pr create \
     --title "🐛 [fix] <area>: <one-line bug summary>" \
     --label factory-qa \
     --label "$([[ "$SIGNAL" = "objective" ]] && echo auto-merge-candidate || echo needs-human-review)" \
     --body-file /tmp/factory-qa-pr-body-${N}-${slug}.md
   ```

   PR body = the marker blocks of writing-standard.md § 2
   (`.claude/bin/factory-pr-body.sh --skeleton`): status card with
   `Closes #${ISSUE_N}`, Problem (the failing assertion / signal type, lettered
   steps, screenshot), Solution (plain bullets), Acceptance criteria with proof
   lines, Iteration history, Risk (🟢/🟡/🔴 + Door + Blast radius — subjective
   signals are never 🟢).
   Forensics excerpts go in the proof lines, not as file lists.
   After opening the PR and after each later push, follow
   `.claude/skills/factory-board/references/pr-author-notes.md`: one file-level review
   comment per changed file and a few critical inline notes, with Purpose, What changed,
   and Why it matters. Confirm them before handing the PR to review.

5. **Run reviewer skills against the PR (parallel where possible):**
   ```bash
   # /review — primary code review
   # /plan-eng-review — architectural sanity, regression risk
   # /pr-security-review — the one security check, every PR (references/board-tester.md → "Security pass")
   ```
   Capture each reviewer's verdict in the PR comments. If any reviewer
   flags a blocking issue, leave the PR open with `needs-human-review`
   label and move on.

6. **Auto-merge gate** (CI must enforce — orchestrator should NOT merge
   itself):
   - Label `auto-merge-candidate` AND
   - All reviewers green AND
   - CI green AND
   - PR < 200 LOC changed
   - Otherwise: leave open for human merge.

7. **Reference the PR everywhere:**
   - In `queue.md`: `[b] /foo → BUG-N.M → #${ISSUE_N} → PR #${PR_N} (iter:N)`
   - In `iteration-N.md` Section 4 (Fixes attempted): record GH issue +
     PR number + reviewer verdicts + auto-merge eligibility.

**On the active branch (the loop's working branch), only commit:**
- The forensics fixture extension (iter 2 onwards, separate commit)
- The per-iter close-out commit `🧪 [test] factory-qa: iter N (X bugs, Y items, Z PRs opened)`
- The per-iter `iteration-N.md` + `QA-REPORT.md` + `queue.md` updates
- New `e2e/paths/<slug>.spec.ts` files (these ARE the deliverable)

**Never on the active branch:**
- A change to production code (`client/`, `server/`, `shared/`) — those
  go through PRs.
- A `🚧 [wip] factory-qa:` commit for an unresolved fix — close the fix branch and leave
  the GH issue open instead.
