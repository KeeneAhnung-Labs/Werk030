# Routing: which path builds the work

The rule `factory-collect` follows, and the one to apply by hand when you are not sure the board is
the right tool. It is implemented in `skills/factory-collect/scripts/collect_handoff.py`
(`route` and `fork`); if this page and the script disagree, the script wins.

## 1 · Findings → tickets

| The project has | Path |
|---|---|
| `/to-spec` and `/to-tickets` (the mattpocock-skills pack) | Findings doc → `/to-spec` → `/to-tickets` → step 2 |
| Either one missing | File each finding straight into the board's **Backlog**, and say why |

## 2 · Tickets → build

| Tickets | `/implement-spec` installed | Path |
|---|---|---|
| 1–5 | yes | One `/implement-spec` session (no QA lane) |
| 1–5 | no | Add the tickets to **Backlog**, then `/factory-board lint` and `/factory-board run` |
| 6 or more | either | Add the tickets to **Backlog**, then `/factory-board lint` and `/factory-board run` |

The cut-off is `SMALL = 5` in the script. Also pick the board when you want to walk away: it runs
build → QA → review → merge gate on its own.

## What routing never does

- It never moves a card to `Ready`: a person does that.
- It never edits app code: building happens in the path it picks.
