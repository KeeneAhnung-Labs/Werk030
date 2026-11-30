# Onboard error recovery

Read this when any onboard step fails: the exact line the user sees per failure, and the
limits of board-upgrade recovery. Loaded from [onboard.md](onboard.md).

The user never sees a raw stack trace — they get a diagnosis and the exact next command. Every
halt says what was tried, what failed, the exact fix, and "re-run `/factory-board onboard` — your
answers are kept and it resumes at <step>".

| Step | Failure | What the user sees |
|---|---|---|
| 1 | Pack files not found (plugin) | `🛑 Can't find the factory-board plugin files. Run the one-line installer (get.sh) or ./install.sh <this-dir> from a checkout, then re-run onboard.` |
| 1 | A tool install declined (git, gh) | `Without <tool> the board can't <why>. Your answers are saved — run <command>, then re-run onboard.` |
| 1 | Node declined, or `npx skills add` fails | `⚠️ Required worker skills remain unavailable: <exact names>. Install for <host> and restart.` Setup stays red; dispatch halts before claims. |
| 1 | Workflow still fails `node --check` after the re-copy | `🛑 .claude/workflows/factory-wave.js is corrupt. Re-run ./install.sh <this-dir> — don't hand-edit it.` |
| 1 | settings.json invalid JSON | `✋ .claude/settings.json is not valid JSON; I left it untouched. Fix it, then re-run — only the settings entries repeat.` |
| 2 | Scope refused in the browser | `🔑 GitHub asked for project,read:project,repo and you said no. Without them I can't read or move cards. Re-run: gh auth refresh -s project,read:project,repo.` |
| 2 | Repo create refused | `📦 GitHub refused to create the repo (org admin required, or the free-repo quota). Pick an existing repo, or create one in the web UI, then re-run.` |
| 3 | Org project denied | `🔑 You can't create projects under <org>. Ask an org admin, or use your account: gh project create --owner @me.` |
| 3 | Board read-only | `🔑 That board is read-only for your account. Get write access, or pick another.` |
| 3 | board-migrate exits 2 | Show its `error` and recovery-file path. Some changes may already be applied. Keep the board stopped and the recovery file; fix the access/read/write failure, then re-run the same command from the same project root. A concurrent-edit conflict needs review of the saved original/desired state; never delete the record to bypass it. |
| 4 | `git push origin main:staging` rejected | `🌿 Couldn't create staging (<reason>). Create it on GitHub, or pick main.` |
| 5 | `coverage` exits 1 | Not an error: fix the mapping, re-run `coverage`, then show the result. |
| 5 | Two managed blocks / dangling marker | `✋ AGENTS.md has <n> factory-board markers. Leave one begin/end pair (or none) and re-run.` |
| 7 | A ping fails | One ❌ line with the reason and what to add; the source is left out; onboard continues. |
| 8 | File not writable | `🛑 Can't write <path> — check permissions.` Answers kept; re-run resumes at Review. |

## Upgrade recovery limits

The recovery file is durable before any GitHub write, records verified progress, and is retained
on failure. Full cursor pagination covers boards beyond 500 cards; missing/partial pages block
writes. A lost mutation response is checked against GitHub before an operation can repeat.
Completed records retain the latest snapshot until a later, fully snapshotted migration replaces
them. The local OS lock releases automatically on a crash; run upgrades from one project root.

New nonempty task statuses and edits after a verified restore are preserved. Changed options,
labels, or conflicting unfinished restores halt for review. Deleted cards are never recreated.
GitHub cannot atomically compare a read with a field rewrite: edits made in that narrow interval,
or an intentional clear before the first post-rewrite observation, cannot always be distinguished
from the rewrite clearing a status. **Keep workers and people from editing this board during its
upgrade.** This is resumable recovery, not a promise of an atomic rollback. Do not hand-edit or
remove a pending recovery record; use its saved state to reconcile a conflict before retrying.
