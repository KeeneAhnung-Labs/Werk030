# Phase 1 — Pilot and spike results

Option names follow `03-DELIVERY-PLAN.md` §2: A is Paperclip as is, C is the hybrid import (our own console).

## 1.3 · Paperclip pilot (D3) — not run

**D3 answer (owner, 16 Dec 2026):** build the console directly. No pilot was run, so there are no
measurements of Paperclip's memory, cost per card or fit.

## 1.4 · Adapter spike — pending

`cd spike/adapter && bun install && bun spike`. Until it passes, runs use `claude -p` (delivery plan §3.5).

| Metric | Result |
|--------|--------|
| Adapter version | — |
| Tokens per card | — |
| Cost per card | — |
| Wall time | — |
| Server-free | — |

**Spike verdict:** ☐ PASS (option C can use the adapter)  ☐ FAIL (option C stays on `claude -p`)

## 1.5 · Gate G1 — option decided 16 Dec 2026; D2 and D5 open

**G1 decision (owner, 16 Dec 2026):** option C, build the console directly.

- **Why:** the console, workers and crews already exist. Option A would replace that work.
- **Not evaluated:** the condition in §2 that would flip the choice to A. The decision rests on what is
  built, not on a comparison.
- **D2:** open. Do the approver and marketing roles need GitHub accounts, or is the console enough?
- **D5:** open. Subscription seats or API keys, and do the provider's terms allow unattended runs?
