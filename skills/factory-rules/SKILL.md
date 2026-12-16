---
name: factory-rules
description: Non-negotiable rules for an adopted repo — the generic factory rules (no secrets, no hardcoded market text, verify before push, protected paths, lane label, no agent merges, no Co-Authored-By, Opus cap) plus the adopter's own rules from docs/ADOPTER-CONTEXT.md, as agent-readable checks with a way to verify each. Load it before writing any change in a repo that has docs/ADOPTER-CONTEXT.md or a factory block in AGENTS.md, and grade against it when reviewing a diff or PR there. Use when the user says "factory-rules", "check the rules", "does this break our rules", or asks whether a change is allowed in an adopted repo.
---

# factory-rules

Two rule sets apply to every commit in an adopted repo. Apply them before writing; grade after
reviewing.

## 1 · Load the adopter's rules

Read `docs/ADOPTER-CONTEXT.md` in the repo you are working in. It holds the adopter's products,
verify commands, protected paths, non-negotiable rules, and market and locale notes. Its rules
come first: number them `A1`, `A2`, … in the order the file lists them.

If the file is missing, say so in one line (`⚠ no docs/ADOPTER-CONTEXT.md — generic rules only`),
apply only the rules below, and suggest copying the factory's `docs/templates/ADOPTER-CONTEXT.md`
into the repo.

## 2 · Generic factory rules

| # | Rule | How to verify |
|---|---|---|
| F1 | No secrets in git: no `.env`, credentials, PEM keys or real tokens. | Grep the diff; the `guard-secrets` and `guard-key-literals` hooks catch most cases. |
| F2 | No market text in code. Country, currency, form of address, prices and customer or brand names come from the product's tenant or locale config, as the adopter context says. | Grep the diff for hardcoded market strings. |
| F3 | Run the verify commands from the adopter context before every push. | Confirm they pass locally; quote the command and result. |
| F4 | Never touch the protected paths listed in the adopter context without a human decision. | Compare the diff's paths with the list. |
| F5 | Every PR states `Lane: green/yellow/red` and lists every red path it touches. | Check the PR body. |
| F6 | Agents never merge, publish, or approve in a human's place. A decision a human owns goes to `needs-you`. | Check the run's actions against its card. |
| F7 | No `Co-Authored-By` trailer on any commit. | Check commit messages on this branch. |
| F8 | At most 1–2 Opus agents at a time. 3+ hit 429 rate limits. | Never spawn more than 2 Opus sessions concurrently. |

## Usage for factory-build

Before writing code: confirm the planned change is compatible with every `A*` and `F*` rule. If it
would break one, stop and flag it to the human.

## Usage for factory-qa and factory-review

After reading the diff: grade each rule as ✅ Pass, ⚠ Warning (possible violation), or ❌ Fail
(confirmed violation). Include a one-line evidence cite for each non-pass. A ❌ on any rule is a
blocking finding: it fails QA, and in Review it bounces the card.
