<!--
Template. Copy this file into your own product repo as `docs/ADOPTER-CONTEXT.md` and fill it in.
The `factory-rules` skill loads `docs/ADOPTER-CONTEXT.md` from the adopted repo: the build lane
reads it before writing code, and the QA and review lanes grade every PR against "Non-negotiable rules".
Replace every <placeholder>. Delete example rows and rules that do not apply to you.
If this file disagrees with the repo's own AGENTS.md or CLAUDE.md, the repo wins: fix this file.
-->

# Adopter context: <team or org name>

What Werk030's agents must know about this team and its products. Keep it short and factual.
Name roles, never people.

## Products and repos

One row per repo the factory works in. The verify commands are what the lanes run before every push
and what the merge gate binds to the head SHA.

| Repo | Stack | Default branch | Verify commands |
|---|---|---|---|
| `<org>/<repo-web>` | <e.g. Nuxt 4, Nitro BFF, Bun> | `main` | `<bun run typecheck>`, `<bun run test>` |
| `<org>/<repo-api>` | <e.g. FastAPI, Python, uv> | `main` | `<uv run ruff check .>`, `<uv run pytest -m "not live">` |

**Reference repos (read only, never commit):**

| Repo | Why agents may read it |
|---|---|
| `<org>/<repo>` | <reference patterns only> |

## Protected paths

Changes here are lane **Red** (see the Werk030 `AGENTS.md` → Change lanes) and always wait for a
human before production.

| Path or pattern | Why |
|---|---|
| `<db/migrations/**>` | Schema |
| `<server/auth/**>` | Access control |
| `<billing/**>` | Money |
| `<infra/**>`, `<.github/workflows/**>` | Infrastructure and CI |

## Non-negotiable rules

Each rule needs a check an agent can run on a diff. The review lane grades every rule as pass,
warning or fail, and a fail blocks the merge. The rules below are examples carried over from the
first team that used Werk030; keep, change or delete them.

| # | Rule | How to verify |
|---|---|---|
| 1 | Code, identifiers and commits are in English. User-facing copy is in the product's locale (e.g. `<es-419>`). | String literals in source are English; user-visible copy matches the locale. |
| 2 | No market text in code: no country names, currency symbols, forms of address, prices or customer names. Market text comes from tenant config. | Grep the diff for hardcoded market strings. |
| 3 | Never pass the user's JWT downstream. The BFF calls services with its own service token. | No user `Authorization: Bearer` header in BFF → service calls. |
| 4 | Every GET route returns `{ _degraded: true }` on a 5xx, never `null`. | Read the error handlers of changed GET routes. |
| 5 | Every BFF call to an internal service is HMAC-signed (`<signedProxyHeaders(event)>`). | Internal fetch calls use the signing helper. |
| 6 | Shared UI components use the `<Prefix>*` name prefix. | A component used by more than one feature is named `<Prefix><Name>`. |
| 7 | `<tool>` stays pinned at `<version>` because `<reason>`. | `package.json` (or lockfile) does not move it. |
| 8 | No `Co-Authored-By` trailer on any commit. | Commit messages on the branch. |
| 9 | Run the repo's verify commands before every push. | The PR shows their output for the head SHA. |
| 10 | At most 1–2 Opus agents at a time; 3 or more hit rate limits. | Never more than 2 concurrent Opus sessions. |

## Roles

Map Werk030's roles (`docs/01-BRD.md` §4 in the Werk030 repo) to how your team works.

| Werk030 role | Who holds it here (role, not name) | Notes |
|---|---|---|
| Owner / operator | <e.g. technical lead> | Human merges for money, auth, schema |
| Engineer | <e.g. engineers> | |
| Approver | <e.g. product or commercial lead> | Approves spec cards, gives business acceptance |
| Marketing | <e.g. marketing team> | Reviews and publishes launch drafts |
| Sponsor | <e.g. managing director> | Budgets and escalated decisions |

## Market and locale

These values belong in the org's settings in the console, not in code. List them here so agents
know where to look and what reviewers check against.

| Setting | Value |
|---|---|
| Locale agents write content in | `<en>` |
| Currency | `<EUR>` |
| Form of address and register | <e.g. informal> |
| Time zone | `<UTC>` |
| Brand voice | <one or two lines, or a link in the repo> |

## Process

Examples; adapt them.

- Everything starts as a ticket, including business ideas. Decisions are written in the ticket,
  not in chat or DMs.
- At most 2 cards in progress per person.
- PRs close their issue with `Closes #N`. A human reviews within 48 hours.
- A Friday summary with screenshots goes to the owner and the approver.
- Stable IDs from the product docs (e.g. `BR-xx`, `NFR-xx`, `UC-xx`, `ADR-xxxx`) are cited in
  tickets and PRs.
- GitHub plan limits that matter: <e.g. no branch protection on the Free plan>.

## Writing

- Commits are short: what changed and why.
- Engineering notes, code comments and PR text: English.
- Content for end users and for the approver and marketing roles: the locale above.
