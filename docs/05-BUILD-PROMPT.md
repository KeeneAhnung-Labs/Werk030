# Build prompt

Open a new Claude Code session at the root of your Werk030 checkout and paste the prompt below. You
can paste it again in later sessions: each run continues from the first open item.

---

Continue building Werk030 in this repo.

Before writing anything, read AGENTS.md, docs/RENAME-PLAN.md (§6 status and §8 known gaps) and
docs/03-DELIVERY-PLAN.md (§8 Progress and §9 Current work). Then pick the first open item, tell me
which one and why, and wait for my OK before you change files.

How to work:
- Run the verify commands from AGENTS.md before and after each step. If something fails before you
  change anything, tell me and stop: don't fix unrelated failures without asking.
- One item per commit. Tick a §8 box only when its check passes, and put the short SHA next to it.
- `factory-cli/` dependencies stay clap, serde/serde_json, anyhow, regex and globset. Ask me before
  adding anything. Exit codes stay as they are (7, 8, 9, 64, 78, 79).
- Keep stable IDs (`FBR`, `FNFR`, `FRN`, `FADR`): never renumber. Run the ID check in CLAUDE.md
  after any doc change.
- No company, product, person or market names in code or docs. Market text comes from org settings.
- Never commit to an adopted product repo from here. Ask me before any GitHub write outside this
  repo, including creating a repo or a Project.
- Don't install or run Paperclip.
- At most 1–2 Opus subagents at a time. Give each writer its own worktree and files no one else
  touches.
- Commits are short (what changed and why), with no Co-Authored-By.

When you stop, give me a short status table: item, state, SHA, and what is not verified.
