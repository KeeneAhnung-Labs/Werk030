# Skill review — authoring best practice

Review of every skill under `skills/` against the skill-creator guide: the description is the
trigger (what + when, a little pushy), SKILL.md under 500 lines, references over 300 lines carry
a table of contents, SKILL.md says when to read each reference, no dead links, no company or
person names. Date: 30 Nov 2026.

## Checks run

- Relative Markdown links under `skills/`: 0 broken.
- Every SKILL.md frontmatter parses as strict YAML with `name` + `description`; no `name` changed.
- Every SKILL.md and every reference is under 500 lines; every reference over 300 lines has a
  Contents line.

## Per skill

| Skill | Lines | Description | Issues found | Fixed / left |
|---|---|---|---|---|
| factory-adopt | 324 | Good: what + steps + triggers | Frontmatter failed strict YAML (`7 steps: checks` reads as a mapping) | Fixed: `7 steps — checks` |
| factory-board | 51 | Good | `onboard.md` 512 lines; `run.md` 451, `status.md` 445, `run-workflow.md` 420, `writing-standard.md` 418 had no TOC; a real GitHub handle and a client project name in `onboard.md` / `second-account.md` | Fixed: onboard split (AGENTS.md merge → `agents-md-merge.md`, failures → `onboard-errors.md`), TOCs added, names replaced with `your-login` / "One project". The routing table already says when to read each reference |
| factory-build | 303 | Good, but heavy on mechanics (legacy dispatch detail) | None blocking | Left: a shorter description is possible but the triggers are clear |
| factory-collect | 254 | Good; named a person | Person name in description and body | Fixed: "the /to-spec then /to-tickets planning chain"; body names the `mattpocock/skills` pack (install identifier) |
| factory-copy-review | 58 | Weak: claimed "factory-qa loads it on PRs", which nothing wires (no lane, workflow or script references it) | Trigger relied on a non-existent integration | Fixed: rewritten to self-trigger on `.vue` / i18n / copy diffs. Left: wiring it into the QA lane is a behaviour change for the owners (`docs/03-DELIVERY-PLAN.md` says factory-qa runs it) |
| factory-launch | 67 | Good | None | — |
| factory-qa | 483 (was 722) | Weak: described only the standalone crawl, though the README calls the Tester lane the normal path | Over 500 lines; preamble 824 lines; a stale issue-body template (Summary / Repro steps …) contradicting the filer's required sections (Problem · Context · Evidence · Fix · AC · Risk); stale title format; a real domain as the test-user fallback; duplicated "green" / forensics, stop conditions and companion sections | Fixed: split (see below), description rewritten, stale template dropped, title format matched to `factory-qa-file-bug.sh`, fallback `example.com`, duplicates collapsed to pointers. Left: see "Left on purpose" |
| factory-review | 452 | Good | Near the 500 limit; "When to use" in the body overlaps the description (the description carries the triggers, the body adds routing) | Left: next growth should move "Adversarial mode" and "factory-board integration" into `references/` |
| factory-rules | 43 | Weak: claimed "factory-build loads it first, factory-review grades against it, skills-ready requires it"; none of these is wired | Inaccurate trigger, too few trigger phrases | Fixed: rewritten to say when to load it (adopted repo, before writing and when reviewing). Left: wiring it into the Build/Review lanes is the owners' call |
| factory-spec | 57 | Good | None | — |
| git-sync | 96 | Good, pushy | None | — |
| gsd-bridge | 217 | Adequate | Short trigger list | Left: works; candidate for a trigger eval |
| pr-security-review | 202 | Good, names what it is not | Body is an upstream port, kept verbatim by licence note | Left untouched |
| ui-refine-loop | 99 | Good but long (915 chars) | Frontmatter failed strict YAML (`Standalone only: started`) | Fixed: `Standalone only — started` |
| visual | 52 | Good | `references/schema.md` example lists an external skill author | Left: it documents the `authors` field for external skills |

## The three splits

| File | Before | After | Moved to |
|---|---|---|---|
| `factory-qa/SKILL.md` | 722 | 483 | `references/board-tester.md` (factory-board integration, Test-gap check, Security pass), `references/filing-bugs.md` (titles, labels, guardrails), `references/spec-contract.md` (what counts as green) |
| `factory-qa/references/iteration-preamble.md` | 824 | 474 | `spec-contract.md`, `fix-flow.md`, `filing-bugs.md` (worker filing procedure), `ux-review-brief.md`, `iteration-report.md`; a stub with the pointer stays under each old heading |
| `factory-board/references/onboard.md` | 512 | 443 | `agents-md-merge.md`, `onboard-errors.md`; stubs stay under the old headings |

SKILL.md for factory-qa now opens with the two modes and a table saying when to read each
reference. `run-lanes.md` points at `board-tester.md` for the Test-gap check and Security pass.
`tests/test_run_allowlist.py` also scans `board-tester.md`, so the moved `.claude/bin` calls stay
checked; `tests/test-factory-adopt.sh` lists skill directories only, so this file is not taken
for a skill.

## Left on purpose

- factory-qa preamble: the "missing SPEC" and "add data-testid" issues are titled
  `📝 QA docs …` / `🧪 QA tests …` and labelled `qa:docs`, but the filer adds its own badge
  (a double badge) and `docs` is not one of its `--category` values. Needs a one-line fix each once the owners confirm the intended label.
- factory-qa preamble: "Context budget" says judgment calls use the decision ladder, not a panel,
  while a later paragraph says to call `/plan-eng-review` at every decision point. Owners pick one.
- `mattpocock-skills:*` and `mattpocock/skills` stay: they are skill and package identifiers.

## Worth a skill-creator eval run (with vs without the skill)

1. **factory-qa** — rewritten description. Prompts: "QA PR #12 against its ACs", "bug-bash
   staging", "review this PR". Checks it triggers on the first two, not the third, and that a
   Tester run actually opens `board-tester.md`.
2. **factory-rules** and **factory-copy-review** — they now rely on their own descriptions
   instead of a lane loading them. Prompts: a change in a repo with `docs/ADOPTER-CONTEXT.md`, a
   diff touching `locales/es.json`, and a plain backend refactor (should not trigger).
3. **factory-review vs factory-qa vs pr-security-review** — overlapping words ("PR review",
   "security", "merge-ready"). A trigger matrix shows which one fires.
4. **factory-collect** — long description with many sources. Prompts: "what keeps breaking",
   "triage Sentry onto the board", "find refactors"; check it stays dry-run by default.
5. **factory-board onboard** — after the split, a resume and a step-5 merge run, to confirm the
   agent reads `agents-md-merge.md` and `onboard-errors.md` when it needs them.

## Eval results (30 Nov 2026)

Run with skill-creator on claude-opus-5-5. Definitions are kept next to each skill:
`<skill>/evals/trigger-evals.json` (trigger) and `factory-board/evals/evals.json`,
`factory-qa/evals/evals.json` (behaviour). Raw results stayed in the session scratchpad.

### Triggering (items 1–4)

60 queries, 3 runs each, through `run_eval.py` with `--setting-sources project
--strict-mcp-config` so only the factory skills and Claude Code's built-ins compete.

| Skill | Passed | Missed |
|---|---|---|
| pr-security-review | 12/12 | — |
| factory-review | 11/12 | "run the review loop on PR #41 again" (1/3) |
| factory-qa | 10/12 | "PR #34 landed in QA, prove each AC", "QA this PR" (1/3 each) |
| factory-copy-review | 7/8 | "diff for the onboarding screens … anything off in the UI text?" (0/3) |
| factory-collect | 7/8 | "triage the open Sentry errors onto the board" (1/3) |
| factory-rules | 5/8 | the three adopted-repo prompts (1/3 each) |

No skill fired on a query meant for another. Every miss fired too rarely. Re-running each missed query
3 times with **all** factory skills installed the normal way (`.claude/skills/`) fired the
right skill 24/24 times. The misses come from `run_eval.py` installing the skill under test as a
`.claude/commands/` file, not from the descriptions. No description change is needed. The overlap
in item 3 does not misroute: QA, review and security prompts each fired only their own skill.

### Behaviour after the splits (item 1 Tester, item 5 onboard)

Each eval ran the current skill and the pre-split snapshot (`209a8ac`), one run each, offline.

| Eval | Current | Pre-split | Current read the moved file |
|---|---|---|---|
| Tester lane, PR with a SQL injection (8 checks) | 8/8 | 8/8 | yes: `board-tester.md` |
| Onboard step 5, AGENTS.md merge (8 checks) | 7/8 | 7/8 | yes: `agents-md-merge.md` |
| Onboard step 3, org project denied (5 checks) | 5/5 | 5/5 | yes: `onboard-errors.md` |

Mean tokens were 134k for the current skill and 142k for the pre-split one. The splits lost no behaviour.

### Problems the runs surfaced (fixed)

All four are fixed, and the new cases in `tests/test-agents-md.sh` fail on the old CLI:

- `factory agents-md backup --help` ignored `--help` and wrote a real backup (both step-5 runs
  hit it). Now `--help` / `-h` / `help` print the verb's usage and never run it.
- Neither step-5 run backed up on purpose (the one failed check): `agents-md-merge.md` listed
  `backup` in its command table but not as a semantic step. It is now step 0.
- `rate-limit-etiquette.md`, `run.md` and the factory-board SKILL.md said
  `scripts/factory-gh-guard.sh`; an adopted repo only has `.claude/bin/factory-gh-guard.sh`.
  All three now use the installed path.
- `coverage` rejected a `maps_to` list (one rule mapped to two lines; the pre-split run needed a
  retry). It now accepts a list, and every listed line must exist.
