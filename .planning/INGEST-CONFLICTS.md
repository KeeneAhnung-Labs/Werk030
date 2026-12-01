## Conflict Detection Report

Mode: new. Docs ingested: 10 (1 ADR by owner override, 1 PRD, 2 SPEC, 6 DOC). No UNKNOWN or low-confidence-UNKNOWN classifications. Locked ADR set: 1 document (docs/03-DELIVERY-PLAN.md), so no LOCKED-vs-LOCKED comparison is possible.

### BLOCKERS (0)

None.

### WARNINGS (3)

[WARNING] Cross-reference cycle among the BRD, NFR and delivery plan
  Found: classifier cross_refs form cycles: docs/01-BRD.md → docs/02-NFR.md → docs/01-BRD.md; docs/01-BRD.md → docs/03-DELIVERY-PLAN.md → docs/01-BRD.md; docs/03-DELIVERY-PLAN.md → docs/02-NFR.md → docs/01-BRD.md → docs/03-DELIVERY-PLAN.md.
  Impact: the synthesizer contract says to record cycles as blockers and skip synthesis of the cyclic set. These are mutual citations between three sibling docs that each state their own role (what / how well / how and when), and synthesis here reads each doc once and never follows references, so no loop can occur. Strict handling would have blocked all core extraction (FBR, FNFR, FADR), which the owner's instructions require. This report therefore downgrades the cycle to a WARNING and extracted the three docs anyway. This is a deliberate deviation from the default rule.
  → Confirm the downgrade is acceptable. If you want the strict rule, treat this as a blocker and re-run with the cross-refs removed from the manifest for these three docs.

[WARNING] Language of spec content: BRD rule versus architecture reference
  Found: docs/01-BRD.md FRN-03 says content that agents write for people, including "specs for the approver", is in the org's `locale` setting (default `en`). docs/06-ARCHITECTURE.md §5 says "Spec drafts, task titles, card bodies → English (operator-facing)", and AGENTS.md (outside the ingest set) says "Spec and task titles → English".
  Impact: PRD outranks DOC, so FRN-03 would win by default, but the lower-precedence wording is also what the repo's own AGENTS.md enforces, so auto-resolving would contradict a binding repo rule. A roadmap item for the spec crew could be written either way.
  → Decide whether specs follow the org `locale` (FRN-03) or stay English (06 and AGENTS.md). Then fix the losing text in docs/ first, since docs/ decides. Intel kept both wordings: FRN-03 in requirements.md, the 06 wording in context.md.

[WARNING] Dependency pinning: FNFR-37 versus the technology register
  Found: docs/02-NFR.md FNFR-37 requires "Imported Paperclip packages and crewAI pinned to exact versions". docs/08-TECHNOLOGY-REGISTER.md lists crewAI as `>=1.0.0`, FastAPI `>=0.115.0`, Nuxt `^4.0.0`, Drizzle `^0.44.0`, and Bun `1.2+` under a "Pinned version" column. docs/RENAME-PLAN.md §8.3.3 also notes `@paperclipai/adapter-claude-local` is not in `package.json`.
  Impact: both sources are SPEC (equal precedence; the register is low confidence), so no precedence rule picks a winner. A lockfile may satisfy FNFR-37 even with ranges in the register, but the docs do not say so, and the register's own header requires pinned versions.
  → State whether register ranges are floors with exact versions held in lockfiles, or change the crewAI row to an exact version. Edit the doc that loses, in docs/.

### INFO (11)

[INFO] No LOCKED-vs-LOCKED or LOCKED-vs-existing conflicts
  Found: only docs/03-DELIVERY-PLAN.md carries locked decisions (FADR-01 through FADR-08, plus architecture sections 3.1, 3.2 and 3.5). No other ingested doc states a competing decision. Mode is new, so there is no existing CONTEXT.md to check.
  Note: the locked status comes from the owner's manifest override. The source's own status reads "draft — pending the owner's review".

[INFO] Auto-resolved: locked FADR-01 versus open decision D3
  Found: docs/03-DELIVERY-PLAN.md locks FADR-01 (hybrid import) with the flip condition "Pilot result in §2". docs/01-BRD.md §9 lists D3 (pilot Paperclip first?) as Open, and docs/phase1-results.md holds an empty pilot, empty adapter spike and an undecided Gate G1. Progress boxes 1.3, 1.4 and 1.5 are unticked while Phase 2 and 3 boxes are ticked.
  Note: the locked ADR wins as written. The flip condition has never been evaluated. Planning should treat FADR-01 as in force with its flip check outstanding, and not read the empty placeholders as a decision.

[INFO] Auto-resolved by owner directive: ticked progress boxes versus known gaps
  Found: docs/03-DELIVERY-PLAN.md §8 ticks 2.3 (workers, queue, adapter runs, cost ledger), 2.5 (budgets), 3.1 (crews scaffold) and others. docs/RENAME-PLAN.md §8.1 says the console run path does not work end to end (wrong row shape in `claimNextRun`, admission counts the run itself, agent runs start in an empty temp dir, cost always 0, crew dispatch is a stub and never called).
  Note: default precedence would favor the locked plan. The owner instructed that RENAME-PLAN §8 gaps are current-state facts, so they are recorded as open in context.md. Roadmap items must not assume 2.3, 2.5 or 3.1 are working. The gaps bear on FNFR-08, FNFR-21, FNFR-31, FNFR-34, FNFR-36, FNFR-38, FNFR-50 and FNFR-51.

[INFO] Auto-resolved: option labels in phase1-results
  Found: docs/phase1-results.md labels Gate G1 choices "Option A (adapter + self-hosted console)" and "Option C (direct `claude -p`)", and the spike verdict "PASS (Option A viable)". docs/03-DELIVERY-PLAN.md §2 defines A as Paperclip as is and C as the hybrid import that uses the adapter, with `claude -p` only as the §3.5 fallback if the spike fails.
  Note: the ADR wins; phase1-results is DOC and holds only placeholders. The labels in that file should be corrected before anyone fills it in.

[INFO] Auto-resolved: workflow guide versus BRD and plan on where approved cards go
  Found: docs/10-WORKFLOW.md says approved cards "land in GitHub Backlog with lane:spec label". docs/01-BRD.md FBR-12 and FBR-13 say proposed cards land in Backlog and approved cards move to Ready; docs/03-DELIVERY-PLAN.md §3.4 shows the same (create in Backlog, approve, move to Ready).
  Note: the ADR and PRD win over the DOC. Intel uses the Backlog-then-Ready flow.

[INFO] Auto-resolved: architecture reference versus known gap on re-queueing
  Found: docs/06-ARCHITECTURE.md §4 says the admission check "re-queues if caps exceeded". docs/RENAME-PLAN.md §8.1.2 says refused runs become `cancelled`, and AGENTS.md rule 8 also says re-queue.
  Note: the intended behavior (re-queue; FNFR-08, plan §3.5) is kept as the requirement. The current behavior is recorded as a known gap, not as the design.

[INFO] Possible stale text in the architecture reference
  Found: docs/06-ARCHITECTURE.md §3 shows a session cookie as base64 JSON holding `idToken` and `accessToken`. AGENTS.md (outside the ingest set) says the cookie is sealed with h3 and holds identity only, no tokens. The same doc says "Ask CTO" (a role name not defined in the BRD), and docs/10-WORKFLOW.md lists "CTO" in its audience.
  Note: not a conflict among ingested requirements or decisions. Recorded in context.md as possibly stale. FNFR-34 and AGENTS.md rule 2 already state that the user's JWT never goes downstream.

[INFO] Technology register ring and exit status
  Found: docs/08-TECHNOLOGY-REGISTER.md says production needs "every column filled, a security review, and a tested exit", yet PostgreSQL is `production` with an exit (restore drill) the register itself marks not done (Phase 4.1). Infisical is `staging` while FNFR-32 (MVP) requires secrets "only from Infisical at run time". The classifier typed this doc SPEC at low confidence.
  Note: no decision depends on it, so nothing was auto-resolved. The register is kept as one grouped entry with type absent in constraints.md. Re-tag via the manifest if you want it treated as DOC.

[INFO] Agent runtime scope versus open discovery work
  Found: docs/01-BRD.md §6 puts "agent runtimes other than Claude Code (code work) and crewAI (non-code work)" out of scope. docs/RENAME-PLAN.md §8.3 and the research notes refer to agent-neutrality, an agent-adapter contract and other runtimes as later discovery work.
  Note: the BRD stays the requirement. The research notes are raw and unverified and were not used for any requirement or decision.

[INFO] Priority labels versus build order
  Found: FBR-32 (marketing routines) and FBR-49 (agent performance review) are F2 in docs/01-BRD.md, but docs/03-DELIVERY-PLAN.md Phase 3 builds them and boxes 3.3 and 3.4 are ticked.
  Note: no contradiction. Both are kept as F2 in requirements.md with the plan's status recorded in context.md.

[INFO] Ingest scope and classifier limits
  Found: the classifiers read only the first ~50 lines, so the synthesizer read all ten source docs in full. Docs not in the classified set (docs/00-README.md, docs/05-BUILD-PROMPT.md, docs/runbook/, docs/templates/, AGENTS.md, CLAUDE.md) were not ingested. Withdrawn IDs FNFR-20 and FNFR-73 are kept as withdrawn rows. D6 is resolved. The classifier-reported cross_refs for docs/RENAME-PLAN.md include files that are archived or removed (04, 07, tatu-onboard).
  Note: if any of the non-ingested docs hold decisions or requirements, re-run with them added to the manifest.

### RESOLUTIONS (owner, 2026-12-01)

[RESOLVED] Cross-reference cycle: downgrade to WARNING accepted; the three docs are extracted.
[RESOLVED] Language of spec content: ENGLISH. Spec drafts, task titles and card bodies stay English, as docs/06-ARCHITECTURE.md §5 and AGENTS.md say. FRN-03 must be revised in docs/01-BRD.md so its locale rule covers launch drafts, marketing content and summaries only, not specs. Pending doc fix.
[RESOLVED] Dependency pinning: register ranges are floors; exact versions live in committed lockfiles, which satisfies FNFR-37 once crews/uv.lock is committed (it is not today: open gap). The technology register's "Pinned version" column header needs clarifying. Pending doc fix.
