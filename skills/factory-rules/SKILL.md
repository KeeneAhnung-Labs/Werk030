---
name: factory-rules
description: SoulTech non-negotiable rules — load before writing code in any marketplace repo. Encodes the 10 rules from docs/04-SOULTECH-CONTEXT.md as agent-readable checks. factory-build loads it first, factory-review grades against it, skills-ready requires it. Use when user says "factory-rules" or "check soultech rules".
---

# factory-rules

Ten non-negotiable rules for every marketplace repo commit. Apply before writing; grade after reviewing.

## Rules

| # | Rule | How to verify |
|---|---|---|
| 1 | Code in English. UI copy in es-419 (Spanish, Latin America — NOT Spain). | All string literals in source are English; all user-visible copy is es-419. |
| 2 | No market text in code: no `"Bolivia"`, `"Bs"`, `"tú"`, prices, country names. All market text comes from `TenantConfig`. | Grep the diff for hardcoded market strings. |
| 3 | Never pass the user JWT downstream. The BFF uses its own service token. | No `Authorization: Bearer <user-token>` in BFF→service calls; check `signedProxyHeaders`. |
| 4 | Every GET route returns `{ _degraded: true }` on a 5xx. Never `null`. | Check error handlers for GET endpoints. |
| 5 | Every BFF call to downstream services is HMAC-signed with `signedProxyHeaders(event)` (ADR-0017). | Verify all fetch/axios/ofetch calls to internal services use `signedProxyHeaders`. |
| 6 | Shared UI components use the `St*` prefix. | Any component used in more than one feature must be named `St<Name>`. |
| 7 | eslint stays pinned at `^10.13.0` (10.14.0 has a findUp regression). | `package.json` must not bump eslint past this. |
| 8 | No `Co-Authored-By` trailer on any commit. | Check commit messages in this branch. |
| 9 | Run the repo's verify commands before every push: `bun run typecheck && bun run test` (marketplace-web) or the equivalent. | Confirm CI-equivalent commands pass locally. |
| 10 | At most 1–2 Opus agents at a time. 3+ hit 429 rate limits. | Never spawn more than 2 Opus sessions concurrently. |

## Usage for factory-build

Before writing code: confirm rules 1–8 are compatible with the planned change. If a planned change would violate any rule, stop and flag it to the human.

## Usage for factory-review

After reading the diff: grade each rule as ✅ Pass, ⚠ Warning (possible violation), or ❌ Fail (confirmed violation). Include a one-line evidence cite for each non-pass. A ❌ on any rule is a blocking finding.
