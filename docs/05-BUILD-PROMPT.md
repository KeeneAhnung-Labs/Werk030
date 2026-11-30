# Build prompt

Open a new Claude Code session in `~/Consulting/SoulTech/soultech-factory` and paste the prompt below.
You can paste it again in later sessions: each run continues from the first unticked box in
`docs/03-DELIVERY-PLAN.md` §8.

---

Build the SoulTech Factory in this folder, following docs/03-DELIVERY-PLAN.md.

Before writing anything, read docs/00-README.md, docs/01-BRD.md, docs/02-NFR.md, docs/03-DELIVERY-PLAN.md and docs/04-SOULTECH-CONTEXT.md. Then continue from the first unticked box in the delivery plan's §8 Progress. Work only on Phases 0 and 1 until I confirm Gate G1.

How to work:
- If factory-board isn't imported yet (no skills/ folder), box 0.1 comes first: import EricTechPro/super-board at d0b7d5a into the root without overwriting docs/, keep its LICENSE, and credit it in the README.
- Push to origin main after each green box. Don't push tags.
- One Progress box per commit. Tick a box only when its check passes, and put the short SHA next to it.
- Run `bash tests/run-safety.sh` before and after each step. If it fails before you change anything, tell me and stop: don't fix upstream failures without asking.
- Rust port (boxes 0.3–0.6):
  - Behaviour stays identical, including stdout, stderr meaning and exit codes (7, 8, 9, 64, 78, 79).
  - Each ported script keeps its path as a one-line shim `exec factory <subcommand> "$@"`, so skills, workflows and tests don't change.
  - Hooks call `factory hook <name>` directly.
  - Every guard gets a `cargo test` for its blocking and allowing cases.
  - Compare old and new outputs on tests/fixtures before deleting a Python or bash original.
- Dependencies for factory: only clap, serde/serde_json, anyhow, regex, globset. Shell out to `gh` and `git`. No tokio and no GitHub SDK. Ask me before adding anything else.
- Measure FNFR-01 and FNFR-02 the way docs/02-NFR.md describes, and record the numbers with the commit SHA.
- Phase 1 skills and process: write in English, except what Business or Marketing reads (issue templates, launch drafts, acceptance requests), which is es-419. Encode the rules from docs/04-SOULTECH-CONTEXT.md. Don't restate upstream skills.
- Never touch discover-stc-*, other products' boards, the staging VPS or any product repo. Ask me before any GitHub write, including creating a repo or the sandbox repo and Project for the Phase 1 exit test.
- Don't install or run Paperclip: I run the pilot myself.
- Max 1–2 Opus subagents at a time. If you split work, give each writer its own worktree and non-overlapping files. Stream A (Rust) and stream B (skills/process) don't share files.
- Commits are short (what changed and why), with no Co-Authored-By.

When you stop, give me a short status table: box, state, SHA, and what is not verified.
