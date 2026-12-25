## Factory board

Board: Backlog · Ready · Building · QA · Review · Blocked · Done. Labels route: `qa` skips Building · `bug`, `feature`, none → built first.

| When | Use | Never |
|---|---|---|
| Set up / repair the board | `/factory-board onboard` | Don't hand-edit config mid-run |
| Check tickets before a run | `/factory-board lint` | Never run with AC-less tickets |
| Drain the board | `/factory-board run` | Never build, test or merge from the orchestrator |
| Board state / halt | `/factory-board status` · `/factory-board stop` | |
| Build one ticket | `/factory-build` | Never build outside the card's worktree |
| QA a branch, or a live URL alone | `/factory-qa` · `/factory-qa <url>` | Never mark QA pass without evidence |
| Review a PR, merge | `/factory-review` | Never `gh pr merge` direct — merge gate only |
| Turn Sentry, PostHog, PR problems into tickets | `/factory-collect` | Don't skip the verifier; it hands off to `/to-spec` |
| UI polish | `/ui-refine-loop` (human runs it) | board never runs it |
| Diagram / explainer page | `/visual` | |
| Commit, pull, push this branch | `/git-sync` | Never force push or rebase shared history |

| Rule | Value |
|---|---|
| Config | `.claude/factory-board/configs/<slug>.json` |
| Isolation | 1 card · 1 worktree · 1 branch |
| Merge | auto for normal changes · money, auth, destructive schema (DROP/TRUNCATE/RENAME), CI + deployment files, lockfiles, guard config, weaker tests → human (another person than the PR's author, if there is one) · PR > 400 changed lines → human |
| Migrations | additive → robot migrates allowed DBs only · live DB always → 🙋 needs you |
| Blocked card | block-template comment · last line `blocked-by:` · 🙋 = needs you |
| Secrets | Never read `.env`; key names via `.claude/bin/factory-env-check.sh` |

## Writing (factory-board)

| Thing | Format → `.claude/skills/factory-board/references/writing-standard.md` |
|---|---|
| Commit, PR title | `<emoji> [type] scope: subject` + short bullets · ✨ feat 🐛 fix 🔧 chore ♻️ refactor 🧪 test 📝 docs |
| PR body | blocks: status · Problem · Solution · AC + proof · history · Before\|After · Risk — `factory-pr-body.sh` |
| Ticket | Problem · Context · Fix · AC · Risk · Blocked by → `docs/agents/issue-tracker.md` |
| Comment | `[role] [label] status` · Did · ✅ Done · ❌ Not done · Next · ≤ 8 lines |
| PR author notes | file + critical inline review comments: Purpose · What changed · Why it matters → `pr-author-notes.md` |

- Never chain steps with arrows. One step per line, lettered under Where.
- Never link screenshots. Embed a raw URL pinned to a sha.
- Don't repeat file lists in status comments. Don't write "Not verified" or "Next" in a PR body.
