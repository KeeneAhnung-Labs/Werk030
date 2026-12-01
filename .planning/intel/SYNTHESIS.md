# Synthesis summary

Entry point for `gsd-roadmapper`. Mode: new. Precedence: ADR > SPEC > PRD > DOC, with the owner override that docs/03-DELIVERY-PLAN.md is ADR, locked, precedence 0. Rule of the repo: `docs/` decides, `.planning/` plans. Every planning item must cite the stable IDs below, and no new IDs are to be invented.

## Documents ingested (10)
- ADR (owner override, locked): 1 — docs/03-DELIVERY-PLAN.md
- PRD: 1 — docs/01-BRD.md
- SPEC: 2 — docs/02-NFR.md (medium confidence), docs/08-TECHNOLOGY-REGISTER.md (low confidence)
- DOC: 6 — docs/06-ARCHITECTURE.md, docs/09-FACTORY-ADOPTION.md, docs/10-WORKFLOW.md, docs/RENAME-PLAN.md, docs/phase1-results.md, docs/research/2026-11-30-external-research.md
- Not ingested: docs/00-README.md, docs/05-BUILD-PROMPT.md, docs/runbook/, docs/templates/, AGENTS.md, CLAUDE.md.

## Decisions locked: 12 (decisions.md)
- FADR-01 hybrid import (option C); FADR-02 one Nuxt/Nitro app plus workers, no Fastify; FADR-03 Postgres is the queue, NATS only nudges; FADR-04 GitHub is source of truth for dev cards; FADR-05 Claude Code for code, crewAI for non-code; FADR-06 ZITADEL OIDC for people, GitHub App tokens for agents; FADR-07 Rust only for `factory`; FADR-08 Drizzle on postgres-js.
- Four architecture sections of the same locked doc, with no FADR ID: modular monolith (§3.1), agents are principals (§3.1), sources of truth (§3.2), runs/queue/checkout (§3.5).
- Source: docs/03-DELIVERY-PLAN.md. Source status is "draft — pending the owner's review"; locked comes from the manifest override.
- Not decisions: D1–D6 (pending, in requirements.md), RENAME-PLAN R1–R9 (context only), phase1-results checkboxes.

## Requirements extracted (requirements.md)
- Business requirements FBR: 40 — FBR-01–05, FBR-10–15, FBR-20–26, FBR-30–33, FBR-40–49, FBR-50–54, FBR-60–62. Priorities: MVP, F2 (FBR-04, 14, 32, 33, 49, 61, plus the undo part of FBR-47), F3 (FBR-62).
- Business rules FRN: 9 — FRN-01–09.
- Goals: 8 — G1–G8 with metrics.
- Pending decisions: 6 — D1–D6 (D6 resolved 27 Nov 2026; D1–D5 open).
- Also recorded: scope and out-of-scope list, roles and RACI, assumptions, NFR traceability table.
- Acceptance criteria are absent for FBR and FRN rows in the source; verifiable targets live in the FNFR constraints.
- ID format deviation: headings use the source ID verbatim (`FBR-01`), not `REQ-{slug}`, per the owner's instruction.

## Constraints (constraints.md)
- FNFR entries: 65 (63 active, 2 withdrawn: FNFR-20, FNFR-73) from docs/02-NFR.md. Types: 62 nfr, 2 schema (FNFR-91, FNFR-96), 1 protocol (FNFR-34).
- Groups: resources FNFR-01–09, performance 10–14, reliability 20–26, security 30–39, privacy 40–44, cost 50–53, observability 60–63, maintainability 70–76, usability 80–84, agent quality 90–98.
- One grouped entry for the technology register (20 tools with pinned version and ring), type absent.
- Targets marked "proposed" in the source still await owner confirmation. FNFR-07 baseline is still pending.

## Context topics: 8 (context.md)
- Known gaps and current state (RENAME-PLAN §8; treat as unresolved), rename plan history, delivery plan phases/progress/risks, architecture reference, adoption guide, workflow guide, phase 1 placeholders, external research (raw, unverified).

## Progress state to respect (docs/03-DELIVERY-PLAN.md §8, 30 Nov 2026)
- Open boxes: 1.3 pilot, 1.4 adapter spike, 1.5 Gate G1 (D2, D5), 3.2 (runbook and backups outstanding, compose files done), 4.1 production deploy, 4.2 second-org onboarding, 4.3 governance (OPA at runtime, scoring, lessons register, CI).
- Ticked boxes for the console and crews coexist with known correctness and security gaps (RENAME-PLAN §8.1, §8.2). Do not plan as if those paths work.

## Conflicts (INGEST-CONFLICTS.md)
- 0 blockers, 3 warnings, 11 info (auto-resolved or informational).
- Warnings: cross-reference cycle among BRD, NFR and delivery plan (downgraded from blocker, deviation explained in the report); spec-content language (FRN-03 versus docs/06 and AGENTS.md); dependency pinning (FNFR-37 versus the register's version ranges).
- Detail: `/root/repos/Werk030/.planning/INGEST-CONFLICTS.md`

## Files
- `/root/repos/Werk030/.planning/intel/decisions.md`
- `/root/repos/Werk030/.planning/intel/requirements.md`
- `/root/repos/Werk030/.planning/intel/constraints.md`
- `/root/repos/Werk030/.planning/intel/context.md`
- `/root/repos/Werk030/.planning/INGEST-CONFLICTS.md`
