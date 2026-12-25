# AGENTS.md source of truth — onboard step 5

Read this at onboard step 5 (📜 AGENTS.md) before staging any AGENTS.md or CLAUDE.md change,
and when re-install or re-onboard rewrites the factory-board block. Loaded from
[onboard.md](onboard.md).

Goal: one instruction file every agent reads (AGENTS.md); CLAUDE.md is the single line
`@AGENTS.md` plus any Claude-only rules below it. Use the import, not a symlink and not a
deletion: older Claude Code versions, `CLAUDE.local.md` and some settings only load CLAUDE.md,
and a committed symlink breaks on Windows.

**Deterministic — always via the script** (`.claude/bin/factory-agents-md.py`):

| Need | Command |
|---|---|
| What exists, pointer or not | `detect` |
| Back up every instruction file first | `backup` → `.claude/factory-board/backup/<ts>/` |
| Rule units to map | `units --file AGENTS.md --file CLAUDE.md [--file …]` |
| Lossless gate | `coverage --units mapped.json --target <staged AGENTS.md> --target <staged CLAUDE.md>` |
| Size + markers | `check --file <staged AGENTS.md>` (≤ 200 lines, one marker pair) |
| Write | `write --src <staged> --dest AGENTS.md` (atomic) |
| CLAUDE.md pointer | `pointer --tail <claude-only.md> --force` (only after backup + approval) |
| factory-board section | `block` (`--create` when AGENTS.md is new) |

**Semantic — the agent, by these rules:**

0. **Back up first**: run `backup` before you stage anything, and keep the folder it prints for
   the review screen. It is the only undo once step 8 writes, so don't count on a backup from
   an earlier run.
1. **Split** every source (AGENTS.md, CLAUDE.md, `@imports` expanded, CLAUDE.local.md,
   .claude/CLAUDE.md) into rule units with `units`.
2. **Classify each unit**:
   - Duplicate (same directive in both) → keep ONE, the more specific wording.
   - Tool-agnostic CLAUDE-only rule → move into the matching AGENTS.md section.
   - Claude-specific (hooks, slash commands, subagents, model choice, Claude tool names) →
     stays in CLAUDE.md below `@AGENTS.md`.
   - Conflict (same subject, different directive — npm vs pnpm) → NEVER auto-resolve. One
     AskUserQuestion per conflict, quoting BOTH lines verbatim, with file:line.
   - Stale (names a path or script that no longer exists) → ask keep or drop.
3. **Every unit maps to a line.** Write `mapped.json` (the `units` output plus `maps_to`: the
   exact target line, or a list of lines when one rule became several rows; or `dropped`: the
   user's reason) and run `coverage`. Exit 1 → fix before
   showing anything. A unit is gone only when the user dropped it on purpose.
4. **Format** — wording only, meaning unchanged:
   - Sections in order: overview (1 line) · Commands · Where things live · Conventions ·
     Boundaries (Always / Ask first / Never) · factory-board block · Commits and PRs.
   - Tables where rules share a shape; plain, grammatical phrases in the cells.
   - Keep every prohibition a prohibition ("never", "don't"), at normal volume and with its
     reason when the source gives one. Don't soften one into a suggestion.
   - ≤ 200 lines. Overflow → `docs/agents/<topic>.md` with a one-line pointer in AGENTS.md
     (a pointer, not an `@import` — imports do not cut context cost).
5. **Show** the diff of AGENTS.md and CLAUDE.md folded under the coverage line; the step-8
   "Write everything" is the approval. Nothing is written before step 8.

**The factory-board section** sits between `<!-- factory-board:begin vX.Y.Z … -->` and
`<!-- factory-board:end -->`, rendered from `references/agents-md-block.md`. Re-install and
re-onboard rewrite ONLY that block; text outside the markers is never touched.
