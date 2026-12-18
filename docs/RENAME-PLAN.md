---
id: 2026-11-30-rename-plan
type: plan
title: "Rename plan: SoulTech Factory → Werk030 (generic repo)"
created: 2026-11-30
status: done 30 Nov 2026 — steps 0–6 committed; open items in §8
---

# Rename plan: SoulTech Factory → Werk030

> Goal: this repo stops being one company's internal tool and becomes a generic, company-neutral
> factory. **Docs say "Werk030". Code says `factory`.** No company, product, person, market or
> hosting-vendor name stays in the repo, except upstream credits in `LICENSE`/`NOTICE`.

## 1 · Naming rules

| Where | Name | Examples |
|---|---|---|
| Docs, README, UI title | **Werk030** | "Werk030 — documentation index" |
| Code identifiers | **`factory`** | binary `factory`, crate `factory`, package `factory-console`, DB `factory`, env `FACTORY_*`, images `factory-console`, compose project `factory` |
| Skills | `factory-*` | `factory-spec`, `factory-launch`, `factory-rules` |
| Market, language, brand | **org settings only** | locale, currency, brand voice come from `orgs.settings`, never from code, prompts or docs |
| Roles | role names, never people | "owner", "approver", not a name |

Stable IDs (`FBR-xx`, `FNFR-xx`, `FRN-xx`, `FADR-xx`) stay as they are: the `F` means Factory and is
already generic. Company-only entries are marked **withdrawn**, never deleted or renumbered.

## 2 · What the scan found

Scan of every text file, skipping `node_modules`, `.nuxt`, `target`, `__pycache__`, `test-results`,
lockfiles and `.env` (30 Nov 2026). Reproduce with the command in §7.

| Term | Files | Hits | Where it lives |
|---|---|---|---|
| `super-board` / `super-*` (upstream name) | 131 | 1,894 | skills, docs, diagrams, tests, 5 live env vars |
| `soultech` | 64 | 413 | docs (most), compose, Dockerfiles, `stf`, scripts, console, crews |
| `stf` (= **S**oul**T**ech **F**actory) | ~45 | ~770 | binary, crate, shims, hook settings, DB user, docs |
| `es-419` / Spanish UI strings | 30 | 75 | 6 of 28 `.vue` files, 4 server `.ts` files, all 4 crew prompts |
| `marketplace` (company product) | 25 | 118 | docs, `skills/soultech-marketplace-*`; diagram hits are the Claude plugin marketplace and stay |
| Tatú / BuyBolivia / Bolivia | 22 | 164 | docs, `skills/tatu`, runbook, crew evals, one Vue comment |
| `~/Consulting/SoulTech` paths | 9 | 42 | adoption guide, runbook, `factory-adopt` skill |
| Minga / Hetzner / bridge-latam / Bedrock | 20 | 68 | delivery plan, stack blueprint, workflow guide, prod compose |
| Hardcoded dev IDs and passwords | 8 | 26 | `AGENTS.md`, docs 06/09/10, `docker-compose.yml`, `docker/dev/*` |
| Person name ("Eric") outside credits | 1 | 1 | `skills/ui-refine-loop` |

**212 files touched in total.** About 55 are code or config; the rest are docs and skills.

### Already broken in this checkout

- **No `name:` in `docker-compose.yml`**, so the Compose project name is the folder name: `werk030`.
  Scripts and `stf` hardcode `soultech-factory-postgres-1` / `-nats-1`
  (`scripts/factory-org-bootstrap.sh:32`, `scripts/factory-run-trigger.sh:37`,
  `stf/src/cmd/factory_approval.rs:19`). They fail here today.
- **The legacy runner was removed in Phase 0**, but `skills/factory-board/references/run.md:25`
  still tells the agent to start `./scripts/super-board-run.sh`.
- **Not a git repository.** There's no history, so no rollback for a 212-file change.

## 3 · Decisions (recommendation first)

| # | Decision | Recommendation | Alternative |
|---|---|---|---|
| R1 | `stf` binary and crate | Rename to **`factory`** (`factory hook guard-secrets`, `factory merge-gate`) | Keep `stf` and call it an opaque name. Cheaper, but it still means SoulTech Factory |
| R2 | SoulTech content (product skills, context doc, Tatú runbook, stack blueprint) | **Remove from this repo.** Move it to a private overlay repo that the company adopts with `factory adopt`, like any other user | Move to `examples/`. It keeps company data in a public repo |
| R3 | Generic skills now named `soultech-*` | Rename: `soultech-spec` → `factory-spec`, `soultech-launch` → `factory-launch`, `soultech-rules` → `factory-rules` (it reads the adopter's rules file), `soultech-copy-review` → `factory-copy-review` (locale from org settings) | — |
| R4 | UI language | **English by default.** Spanish strings move to org settings and prompts. Proper i18n (a locale catalogue) is a later feature, not part of the rename | Keep es-419 default. It binds the repo to one market |
| R5 | `super-board` naming | Finish the rename to `factory-*` (env vars, `families.json`, docs). Credit upstream in a new `NOTICE` file. **Withdraw FNFR-73** ("upstream stays mergeable"): the skill directories are already renamed, so upstream merges are manual anyway | Keep `super-*` names for upstream merges. Already not true |
| R6 | `VERSION` (`3.3.0` is upstream's) | Reset to `0.1.0` | — |
| R7 | Product name in the UI | Runtime config `appName`, default `Werk030`, overridable by env | Hardcode "Werk030" |
| R8 | Licence | Keep MIT. Add a `Werk030 contributors` copyright line and keep the upstream notice. Choosing the long-term licence is part of the discovery work | — |
| R9 | Organization name (KeeneAhnung Labs) | **Leave it out for now**, as asked. Add it later in one place (`NOTICE`, README footer) | — |

## 4 · Code rename map

| Old | New | Files |
|---|---|---|
| crate/binary `stf` (`stf/Cargo.toml`, `main.rs` `about`) | `factory` (folder `stf/` → `factory-cli/`) | Cargo, `Dockerfile.stf` → `Dockerfile.cli`, shims in `scripts/`, `hooks/settings-*.json`, `tests/test-stf-guards.sh`, `tests/bench-fnfr01.sh` |
| `SOULTECH_FACTORY_DIR` | `FACTORY_DIR` | `stf/src/cmd/factory_adopt.rs`, `factory_update.rs`, `tests/test-factory-adopt.sh` |
| binary override env `STF` | `FACTORY_CLI` (not `FACTORY_BIN`: that name is kept for `SUPER_BOARD_BIN`, the installed-scripts folder) | all shims, `factory-build-dispatch.sh`, tests |
| `SUPER_BOARD_*` (7 vars) and `SB_*` (about 40 vars, e.g. `SB_ALLOW_PROTECTED_PUSH`, `SB_GITHUB_HALT_FILE`) | `FACTORY_*`. Done together in **step 3**, not split across steps | scripts, hooks, `factory-cli/src`, skills, tests |
| DB `soultech_factory`, user `stf` | DB `factory`, user `factory` | 3 compose files, `env.example`, scripts, `factory_approval.rs` |
| container names `soultech-factory-*-1`, `soultech_factory_infisical*` | top-level `name: factory` in compose (staging `factory-staging`), so names are fixed (`factory-postgres-1`) wherever the repo lives; explicit Infisical `container_name`s dropped | compose, 2 scripts, `factory_approval.rs` |
| images `soultech-factory-{console,workers,crews,stf}` | `factory-{console,workers,crews,cli}` | Dockerfiles, prod/staging compose |
| OCI labels `vendor="SoulTech UG"`, `source=github.com/soultech-os/…` | drop `vendor`; `source` from a build arg | 4 Dockerfiles |
| `console/package.json` `soultech-factory-console` | `factory-console` | — |
| `appName: 'SoulTech Factory'`, titles in `app.vue`, `layouts/default.vue`, `login.get.ts`, `crews/main.py` | `runtimeConfig.public.appName` (default `Werk030`) | 5 files |
| email `from: 'factory@soultech'` | require `SMTP_FROM`; dev default `factory@localhost` | `server/utils/email.ts`, `env.example` |
| Spanish email/issue text (`approvals/index.post.ts:69`, `requests/business.post.ts:55`, `github/webhook.post.ts`) | English; locale-aware later | 3 server files + 6 Vue pages |
| crew prompts "You are … for SoulTech", "in es-419", "Bolivia, Bs." | org name, locale and market rules passed in from `orgs.settings` | `crews/crews/*.py` |
| lane routing `'spec': 'soultech-spec'`, `'launch': 'soultech-launch'` | `factory-spec`, `factory-launch` | `stf/src/cmd/impl/lane.sh:176`, `scripts/factory-lane.sh`, `workflows/factory-wave.js:99-100`, `tests/test_injection_guard.py`, `tests/test-factory-adopt.sh` |
| ZITADEL dev instance `SoulTech Factory Dev`, org `SoulTech`, `admin@soultech.dev` | `Factory Dev`, `Factory`, `admin@factory.localhost` | `docker/dev/zitadel*.yaml` |
| hardcoded ZITADEL project/client IDs (`40143…`) in docs and compose comments | `env.example` placeholders only; they belong to one local instance | `AGENTS.md`, docs 06/09/10, `docker-compose.yml` |
| `docs/templates/factory.yaml` `company: SoulTech UG`, examples | `company: <name>`, neutral examples | — |
| crew eval fixtures with BuyBolivia data | a fictional neutral org (`example-org`, invented product) | `crews/evals/*/cases.json` |
| `console/app/pages/orgs/new.vue:9` comment ("Tatú") | neutral accented example | — |
| `spike/adapter/run.ts` "Hello, SoulTech!" | remove the spike (it targets Paperclip, see §8) or neutral text | — |
| `skills/factory-board/references/config-schema.json:164` SoulTech comment | neutral comment | — |

## 5 · Docs plan

| Doc | Action |
|---|---|
| `README.md` | Rewrite as the Werk030 README: what it is, quick start, upstream credit |
| `CLAUDE.md` | Keep the `@AGENTS.md` import and the short repo rules. **Delete the auto-generated Ruflo section** (personal tooling; it contradicts the repo, e.g. `npm run build`). Drop the stale "only design docs" status |
| `AGENTS.md` | Generic rules. Remove the dated status line, product repo names, dev passwords and instance IDs. Market-text rule keeps its intent, with neutral examples |
| `docs/00-README.md` | Werk030 index; drop "Planned orgs" |
| `docs/01-BRD.md`, `02-NFR.md` | Rewrite context and roles generically (owner, engineer, approver, marketing, sponsor already exist). Withdraw company-only IDs: FNFR-20 (Bolivia/Germany hours), FNFR-73 (upstream), the es-419 parts of FRN-03, FNFR-80, FNFR-94. Keep the rest |
| `docs/03-DELIVERY-PLAN.md` | Keep the architecture, FADRs and progress history. Drop dates tied to the company calendar, Phase 4.1 (Minga, Hetzner, Bedrock, Resend) and 4.2 (Tatú). Phase 4.3 becomes generic governance |
| `docs/04-SOULTECH-CONTEXT.md` | **Remove.** Replace with `docs/templates/ADOPTER-CONTEXT.md`: the shape an adopter fills in (products, verify commands, rules) |
| `docs/05-BUILD-PROMPT.md` | Rewrite generically, or remove if nobody uses it |
| `docs/06-ARCHITECTURE.md` | Keep; remove dev credentials, instance IDs and the Bolivia example |
| `docs/07-STACK-BLUEPRINT.md` | **Remove.** It is one company's stack across its products (bridge-latam, marketplace). Lasting choices already live in `08` and the FADRs |
| `docs/08-TECHNOLOGY-REGISTER.md` | Keep; drop Bedrock, Resend, Minga, Traefik-on-VPS rows; owner column becomes a role |
| `docs/09-FACTORY-ADOPTION.md` + `FACTORY-ADOPTION-GUIDE.md` | **Merge into one** adoption guide; remove `~/Consulting/…` paths and product names |
| `docs/10-WORKFLOW.md` | Keep; neutral examples (`acme-web` instead of `tatu`) |
| `docs/runbook/tatu-onboard.md` | Becomes `docs/runbook/onboard-org.md`, generic |
| `docs/phase1-results.md` | Keep as history if it has no company data; otherwise move to the overlay |
| `opa/README.md` | Drop "bridge-latam pattern" wording |
| `console/DESIGN.md` | Remove the marketplace and Tatú references; keep the design rules |
| `LICENSE` + new `NOTICE` | MIT. Upstream super-board credit and commit in `NOTICE` |

## 6 · Execution order

Each step is one commit. Run the checks before and after each one.

0. **Baseline.**
   - Add a root `.gitignore` (`.env`, `node_modules`, `.nuxt`, `.output`, `target`, `__pycache__`, `test-results`, `.DS_Store`). Check that `console/.env` stays untracked.
   - Run `git init` and commit the current state as-is.
   - Run the checks once and record what already fails: `bash tests/run-safety.sh`, `cd stf && cargo test`, `cd console && bun test tests`, `cd crews && uv run pytest -m "not live"`. The last Playwright run shows `failed`.
   **Done 30 Nov 2026, commit `1a0776e`.** 571 files tracked, gitleaks clean on the staged set. Baseline
   (Docker was down):

   | Check | Result | Failing |
   |---|---|---|
   | `bash tests/run-safety.sh` | 50/57 suites pass | `test-collect-file`, `test-file-bug`, `test-merge-gate` ("a hold must emit a pinned request"); `test-release` (missing `.github/scripts/publish-release.sh`); `test-stf-guards` (`env-check --file dotenv` now denied); `test_approval.py` ("current approval resumes even after an outsider fake block"); `test_verification_readiness.py` (exit 66 vs 9 when the items file is absent) |

   **Correction (step 2):** only `test-release` is a real failure. Built fresh from `1a0776e` in a
   separate worktree, `test-stf-guards`, `test-merge-gate`, `test_approval.py` and
   `test_verification_readiness.py` all pass: the baseline ran against a stale `stf` release binary.
   `test-collect-file` and `test-file-bug` failed only when all four suites ran in parallel.
   | `cd stf && cargo test` | 67/67 pass | — |
   | `cd console && bun test tests` | 28 pass, 9 fail, 3 errors | all in `tests/integration/{budget,queue,rbac}.test.ts`: no container runtime (testcontainers) |
   | `cd crews && uv run ruff check .` | 7 errors | import order, unused import, unused `noqa`, blind `except`, env default type |
   | `cd crews && uv run pytest -m "not live"` | no tests collected (exit 5) | `crews/` has no pytest tests |

   A later step passes if it adds no new failures to this table.
1. **Infra names.**
   - Add compose `name: factory`.
   - Rename the DB and user.
   - Remove container names from scripts and `factory_approval.rs`.
   - Rename images and drop the OCI vendor labels.
   - Check: `docker compose down -v && docker compose up -d`, migrations run, org bootstrap script works.

   **Done 30 Nov 2026.** All three compose files validate (`docker compose config`). `cargo test` 67/67,
   safety suite has no new failures. Not yet checked: a live `docker compose up` with migrations and the
   bootstrap script (Docker was down). Images are `factory-stf` until step 2 renames the CLI.
2. **CLI rename.**
   - Rename `stf` → `factory`, along with shims, hook settings snippets, env vars and tests.
   - Check: `cargo test`, `run-safety.sh`, `test-stf-guards.sh` (renamed), and `bench-fnfr01.sh` still meets FNFR-01.

   **Done 30 Nov 2026.** Folder `stf/` → `factory-cli/`, binary and crate `factory`,
   `Dockerfile.cli`, `tests/test-factory-guards.sh`, `SOULTECH_FACTORY_DIR` → `FACTORY_DIR`.
   `cargo test` 67/67; safety suite 56/57 (only `test-release`); `test-factory-adopt.sh` passes;
   FNFR-01 p95 8 ms, peak RSS 4.2 MB. Adopted repos must re-run `factory factory-update` so their
   hook settings call `factory hook …` instead of `stf hook …`.
3. **Skills.**
   - Rename the generic `soultech-*` skills to `factory-*` and update lane routing and tests.
   - Remove the product skills (`soultech-marketplace-*`, `tatu`) and move them to the overlay.
   - Finish the `super-*` names, and fix `run.md` and `families.json`.
   - Check: `run-safety.sh`, `test-factory-adopt.sh` into a scratch repo.

   **Done 30 Nov 2026** in three commits, with a hard rename as decided:
   - **3a:** `soultech-{spec,launch,rules,copy-review}` → `factory-*`. Product profiles moved to
     `archive/` for later deletion. `diagrams/` and its three tests removed.
   - **3b:** all `super-*` names, the `SUPER_BOARD_*`/`SB_*`/`SUPER_*` variables, `sb_gh_*` helpers,
     PR-body markers (`<!-- factory:… -->`), GitHub markers (`<!-- factory-review:report -->`,
     `<!-- factory-collect-fingerprint: -->`) and state paths (`.claude/factory-board/`,
     `docs/factory-board/`). Upstream credit links stay.
   - **3c:** `factory factory-update` step 0 migrates an adopted repo:
     - copies old state to the new paths, with names rewritten
     - parks the originals in `.factory-archive/`
     - drops dead old-name links and restores host links
     - rewrites `stf hook` → `factory hook`

     Covered by `tests/test-factory-update-migrate.sh`.

   Markers already on GitHub tickets are not recognized after the rename. Old findings may be filed
   again once.
4. **Console and crews text.**
   - Add `appName` config, switch to English strings, set the email sender, pass the locale and org name into crew prompts, and add neutral eval fixtures.
   - Check: `bun test tests`, crews tests, one crew run per type in dev.

   **Done 30 Nov 2026.** Decision: the web app is **English only** (no UI locales).
   - **Console text:** all UI text, toasts, emails and the GitHub issue bodies the console writes
     are English.
   - **App name:** `runtimeConfig.public.appName` (default `Werk030`, env
     `NUXT_PUBLIC_APP_NAME`).
   - **Org settings:** default to `en` / `UTC`. The org `locale` now only sets the language crews
     write in: `main.py` passes `task.locale` to the launch, marketing and SEO crews. Their prompts
     and the launch draft headings are English.
   - **Components:** `St*` → `Factory*`.
   - **Package:** `factory-console`.
   - **Checks:**
     - `bun test tests`: 37 pass, integration included. The 3 fails / 3 errors are Bun loading the
       Playwright `.spec.ts` files, as at baseline.
     - `nuxt typecheck` clean.
     - Crews ruff: the 7 baseline errors, no new ones.

   Not done: no live crew run, no visual pass of the pages, and the workers do not send `locale`
   yet (crew dispatch is still a stub, §8.1.6).
5. **Docs.**
   - Apply §5, and run the ID check from `CLAUDE.md` (it must print nothing).

   **Done 30 Nov 2026** by two agents in separate worktrees, then merged.
   - **README, CLAUDE.md, AGENTS.md:** rewritten. The Ruflo section in CLAUDE.md is deleted.
   - **BRD, NFR and delivery plan:** made generic. Withdrawn: FNFR-20, FNFR-73. Revised, keeping
     their IDs: FRN-03, FNFR-44, FNFR-75, FNFR-80, FNFR-94, FBR-10, FBR-11, FBR-22, FBR-23,
     FBR-30, FBR-33, FADR-08.
   - **New files:** `docs/templates/ADOPTER-CONTEXT.md` (adopters keep their copy at
     `docs/ADOPTER-CONTEXT.md`, which `factory-rules` loads) and `NOTICE`.
   - **Archived to `archive/docs/`:** 04, 07 and the second adoption guide, merged into 09.
   - **Ops docs, skills, evals and config comments:** company-neutral.
   - **Checks:**
     - ID check prints nothing.
     - `cargo test` 67/67; safety suite 56/57 (only `test-release`).
     - Console 37 pass (the 3 Playwright files as before); crews ruff 7 (baseline).

   `VERSION` reset to `0.1.0` afterwards (see §8.3.5).
6. **Final scan.**
   - §7 returns zero hits outside the allowlist.

   **Done 30 Nov 2026.** The only hits left are on the allowlist in §7.

**Adopted product repos break when this lands.** They have symlinks to `soultech-*` skills and
`stf hook …` in `.claude/settings.json`. After step 3, run `factory update` in each adopted repo.
A dev database named `soultech_factory` must be recreated (`docker compose down -v`) or renamed
(`ALTER DATABASE soultech_factory RENAME TO factory`).

## 7 · Done when

- This scan prints only allowlisted hits:

```bash
grep -rIniE 'soul[ -_]?tech|buy[ -_]?bolivia|\bbolivia|\btat[uú]\b|es-419|minga|hetzner|bridge-latam|discover-stc|super[-_]?board|SUPER_BOARD_|\bstf\b|~/Consulting|RootPassword1|40143[0-9]{10}' . \
  --exclude-dir={node_modules,.nuxt,.output,target,__pycache__,test-results,.git,archive,worktrees} \
  --exclude={'*.lock',.env,RENAME-PLAN.md}
```

  Allowlist (30 Nov 2026):
  - **Upstream credit:** `super-board` in `NOTICE`, `README.md` and three history lines in
    `docs/03-DELIVERY-PLAN.md`.
  - **Old names on purpose:** `factory-cli/src/cmd/legacy.rs` and
    `tests/test-factory-update-migrate.sh` match old names, because that's what migrating means.
  - **`es-419` as a locale value:** the settings option, one eval case, the copy-review example and
    the adopter template.
  - **The dev-only ZITADEL bootstrap password:** in `docker/dev/zitadel.yaml` (mounted by compose)
    and `docker/dev/zitadel-steps.yaml`.
  - **`archive/`:** skipped entirely, kept until deleted.

- The same checks as step 0 pass, with no new failures.
- A fresh `docker compose up`, migrate, org bootstrap and `factory adopt` into an empty scratch repo all work.

## 8 · Other changes found (not part of the rename)

The scan and inventory surfaced these. Each should be its own change after the rename, ordered by
risk. They are reported from reading the code; none was confirmed by running it.

### 8.1 Correctness (the console run path doesn't work end to end)

**Fixed 11 Dec 2026: items 1, 2, 4, the canonical-JSON half of 5, and crew dispatch from 6.** A run works
in a clone of the card's repository inside one Docker container, may edit it, and its changes become a
draft PR; Stop kills the container; spec, launch and marketing runs call the crews service. Not yet run
against real GitHub or a real model. Still open: the container's network is open; crew runs record no
cost, and a stopped run usually records none; no console screen shows a crew's draft; no replay store and
the subject is unsigned (5); scoring is never called (6). The items below are as
found; 3 was partly fixed for routines.

*Since then (16 to 18 Dec 2026):* the network is closed (FNFR-105), crew drafts appear on approval pages, and a
crew message works once, for one crew. The entries below say what each change left open.

**Added 16 Dec 2026: runs survive a dead worker (FNFR-21)** (migration `0013`, `workers/queue.ts`). After 60 s
without a heartbeat the run is queued again from the start, three attempts at most, and the old container is
killed if it is on the same machine. What a lost attempt spent is not recorded. If the worker dies after
pushing the branch but before saving the result, the next attempt ends in "publish failed" and the first draft
PR stands.

**Fixed 16 Dec 2026: item 3** (migration `0014`, `server/utils/member.ts`). Hiring makes the agent a member under its
own role, with the person hiring as its accountable human; retiring removes the membership. Its run starts only while
the task is assigned to it, and giving the task to someone else stops the run. `runs.started_by` holds the person who
started it. An agent hired before this becomes a member with its next task and keeps no accountable human. Only the
owner can hire, change or retire an agent (FBR-47, §8.2). `agents.budget_daily_usd`
was stored but never enforced, so the API no longer takes it; limits live in `budgets`.

**Added 16 Dec 2026: a request becomes cards** (`server/utils/propose-cards.ts`, `decide-approval.ts`,
`crews/crews/spec.py`, `tests/integration/request-cards.test.ts`). A request from the console, or an issue labelled
`dept:business` or `dept:marketing` by someone who belongs to the repository, starts the org's spec agent once. Its
cards are filed under the request and nobody can start one before a person approves it. If GitHub refuses a decision,
nothing is decided. Until then the spec agent's answer was a text nobody could act on, and approving put the `ready`
label on the request instead of on a card. Open: the label does not move a card on a GitHub project board, so the
CLI lanes do not see the approval; a worker that dies while filing leaves the rest of the cards unfiled, and says so.

**Added 16 Dec 2026: an agent's question gets an answer** (`server/utils/answer-ask.ts`). Until then a person could
only approve or reject a question, and the agent never heard of it. Open: no agent in a run container can ask in the
middle of a run; the question comes from the spec agent's result or from a local agent.

**Added 17 Dec 2026: the approver accepts finished work** (`server/utils/acceptance.ts`, `delivery.ts`, migration
`0017`, `tests/integration/acceptance.test.ts`). When a pull request for a card labelled `needs:acceptance` has every
criterion proved, or is marked ready, the card's approver is asked. The page shows each criterion with its proof,
the screenshots and the preview link. The answer is written on the pull request; a reason for sending back also goes
to the agent's next run, which a person starts. Until then nothing created such a request. Open: the merge itself
does not wait for the answer beyond the gate's `needs:acceptance` rule, and the gate does not read the answer. The
preview link appears only when the pull request has a line `Preview: https://…`; no lane writes one yet. QA agents
that run from the console do not tick criteria.

**Added 17 Dec 2026: a customer-facing merge gets launch drafts** (`server/utils/launch-review.ts`, `launch-drafts.ts`,
`crews/crews/launch.py`, `tests/integration/launch.test.ts`). The merge puts one review in marketing's inbox and starts
the org's launch agent. Its four drafts, or its question, appear on that review, in the org's language and brand voice.
Sending it back starts the agent again with the reason. Nothing is published. Until then the review held only a link to
the pull request, and the agent's text was on no screen. Open: if the worker dies three times, the review keeps saying
"No drafts yet"; sending it back starts the agent again. The agent reads the pull request, not the card it belongs to.

**Added 17 Dec 2026: the Friday summary** (migrations `0018` and `0019`, `workers/summary.ts`, `crews/crews/summary.py`,
`tests/integration/summary.test.ts`). A summary agent and a routine of the type "Friday summary" give the owner, the
approver and the viewers one mail and the page `/orgs/{slug}/summary`. The figures and lists come from the database and
from GitHub; the agent only writes the text, and without it the figures still arrive. Until then a due routine created a
task that no agent ever started: this is fixed for every type of routine, and the monthly SEO review now starts the SEO
crew. Open: there is no sponsor role in the console, so a sponsor is a viewer (FBR-05). Pull requests merged before this
change have no merge date and are not counted.

**Added 17 Dec 2026: quality limits in CI** (`tests/integration/browser.test.ts`, `speed.test.ts`, `tests/coverage-gate.ts`,
`crews/evals/run.py`). They replace the Playwright files, which needed a hand-made session and never ran in CI. They found
and this change fixes: the approvals list took 2.5 s and the dashboard 1.7 s at 10,000 tasks (one query per row); mails named
"/me/inbox", a path nobody can tap (now the full address of the decision, from `CONSOLE_URL`); a person who had to sign in
first landed on the list of orgs; the dashboard figures were an invalid list for a screen reader; the select placeholder was
too pale.

1. `claimNextRun` reads `rows.rows[0]` (node-postgres shape), but `useDb` is postgres-js
   (`console/workers/queue.ts:13-27`).
2. Admission runs **after** the claim marks the run `running`, so the run counts itself (effective
   caps 3 and 1, not 4 and 2). Refused runs become `cancelled` instead of re-queued
   (`queue.ts:29-58`; AGENTS.md rule 8 says re-queue).
3. `agents` and `principals` are separate tables. Routines insert `agents.id` into FKs that point to
   `principals` (`workers/routines.ts:41,53`), and hiring an agent creates no principal row.
4. Agent runs `git init` an **empty** temp dir, not a worktree of the target repo, and cost is
   always 0 on the `claude -p` fallback. Budgets never accrue (`workers/adapter.ts:64-110`).
5. HMAC canonical JSON differs: Python escapes non-ASCII, TS doesn't (`crews/auth.py` vs
   `workers/adapter.ts:39`). Any accented text fails verification. No nonce/replay store, and the
   subject isn't signed. *Fixed 11 Dec 2026 (encoding) and 16 Dec 2026 (each message works once, for the crew it was
   signed for; `crews/tests/test_auth.py`).*
6. Crew dispatch is a stub and never called; GitHub poll sync and scoring are never called. *Fixed 11 Dec 2026 (crews) and
   16 Dec 2026 (poll sync: migration `0015`, `workers/github-sync.ts`). Until then it also filed PRs as issues and never
   closed a card. Scoring is still never called.*

### 8.2 Security (convention, not enforcement)

**Fixed 16 Dec 2026: the audit-log half of 1, and items 2 and 3** (migration `0012`, `server/middleware/org.ts`,
`server/api/github/webhook.post.ts`, `tests/integration/guards.test.ts`). The database refuses changes to old
`activity` rows, for the table's owner too; an owner can still drop the trigger, so a separate application role
is open until there is a production host (D4). A webhook delivery that cannot be saved answers 500 and is safe to
send again, but GitHub does not resend by itself: someone presses "Redeliver", or the poll sync (§8.1.6)
catches up within 10 min. Still open from 1: `approval_requests`. The items below are as found.

**Added 16 Dec 2026: role rules** (`server/utils/access.ts`, `tests/integration/authz.test.ts`). Until then every member
who was not a viewer could write everywhere, so marketing could hire an agent and an engineer could accept a business
card. Now each writing route and each kind of approval names its roles (FNFR-31, FRN-08). Still open from FNFR-95: the
accountable person is not told when an agent is refused; the refusal is only logged.

**Added 16 Dec 2026: hostile text** (FNFR-35, FNFR-101; `console/workers/fence.ts`, `crews/fence.py`,
`tests/fixtures/injection.json`). Card and handoff text is marked as data in every console and crew prompt, and an
agent that obeys it anyway still only gets a draft PR. The agent now also gets the issue's text: it had only the
title, and the closed network kept it from reading the rest. Not checked yet: what a real model does with these texts.

1. Audit log append-only by convention only: the `REVOKE` is commented out
   (`migrations/0001_initial.sql:49-50`). The `approval_requests` REVOKE doesn't bind the table owner,
   and the decide endpoints update it anyway.
2. Org middleware returns `200 {_degraded:true}` when the membership lookup fails
   (`server/middleware/org.ts:20`). An authorization check should fail closed with an error.
3. GitHub webhook returns 200 on internal errors after verification. Deliveries are lost silently,
   so return 5xx and let GitHub retry.
4. **Mostly fixed.** The merge gate counts only a person's `done`, and a red change needs one from someone who is
   not behind the PR (unless nobody else can write). A lane runs with that person's `gh` login, so `guard-outward`
   now refuses an agent that writes `done`. Open: the gate cannot tell a `done` a script wrote with that login
   from a typed one; agents need their own account.
5. Guard hooks exit 0 on their own errors (fail open). They run inside the agent's own process.
   OPA is never evaluated. Console runs have a container (11 Dec 2026) and a closed network (16 Dec 2026,
   FNFR-105); the CLI lanes have neither. These belong in
   the security architecture (discovery work), not in quick fixes.
6. The Codex lane reaches any host by default. `codex.network_domains` limits it to named hosts (18 Dec 2026), but
   no board sets it unless its team does, and it has not been run against a real Codex.
7. **Fixed for Claude Code lanes (18 Dec 2026):** `guard-outward` refuses merge, approve, release, publish and
   `done` commands; the merge gate still merges. Open: Codex and OpenCode lanes run no hooks, and a script that
   hides a command gets past it. Branch rules on GitHub are still the real boundary.

### 8.3 Maintainability

1. **Two drifting copies** of the lane glue: `stf/src/cmd/impl/*` (embedded with `include_str!`)
   and `scripts/factory-*`. 11 of 12 pairs differ today, and only `github_read.py` is identical. Keep one
   source; the shim should call the binary.
   **Done 16 Dec 2026.** `status_render`, `github_read` and `skills_ready` are embedded from `scripts/`. `lane`,
   `approval`, `status` and `collect-state` still exist twice, because the script hands over to the binary;
   `tests/test_lane_script_copies.py` and `tests/test_opencode_lane.py` fail when a pair differs.
2. Default model IDs are hardcoded (`agents.model` default `claude-sonnet-4-6`, crew prompts). Put
   them in config. This also matters for agent-neutrality later.
3. `spike/adapter` and the `@paperclipai/adapter-claude-local` plan: the package isn't in
   `package.json` and the worker always falls back to `claude -p`. Decide this in discovery (the
   agent-adapter contract), then remove the spike.
4. No CI (`.github/` absent). The checks in §6 should run in CI once the repo is on a forge.
5. **`VERSION` reset (R6): done 30 Nov 2026.** Both `VERSION` and `skills/factory-board/VERSION`
   are `0.1.0`.
   - `install.sh` already treated any different version as an upgrade.
   - `scripts/factory-setup.py` compared by order, so it would have skipped the upgrade steps for
     existing `3.3.0` installs. It now uses the same "different = upgrade" rule.
   - `test-install.sh`, `test-setup.sh` and the safety suite pass (except `test-release`).
6. **Done 30 Nov 2026.** The four skill links to never-imported upstream docs now point to:
   - a new `skills/factory-board/references/routing.md`, written from `collect_handoff.py`
   - the skill's own `SKILL.md` and `references/`
7. **Done 30 Nov 2026.**
   - `run.md` (822 lines) split into `run.md` (443), `run-lanes.md` (274, lane lifecycles) and
     `run-halts.md` (130, halt gates and known issues). The workflow, lane prompt and skill
     references now name the file that holds each section.
   - `visual.py` (905) split into `visual.py` (404), `visual_skillmap.py`, `visual_chrome.py` and
     `visual_common.py`. Old and new output are byte-identical for `detect`, `facts`, `skillmap`
     and `render`.
9. **Done 30 Nov 2026: no tracked file is over 500 lines.** Two agents split the remaining ten.
   - **Code:** split into siblings that load by path. Main files re-export the old names. New
     scripts are installed by `install.sh` and the adopt/update links, and `factory status` passes
     its embedded render module as the delegate's extra file. Old-vs-new output was byte-identical
     for status, setup, skills-ready and `visual.py render`.
   - **Skill docs:** split following the skill-creator guidance:
     - `SKILL.md` keeps the workflow, plus a table saying when to read each reference.
     - References over 300 lines got a table of contents.
     - Old headings keep pointer stubs.
   - **Skill review:** all 15 skills reviewed. Findings, fixes and the skills worth a real
     with-vs-without eval run are in `skills/REVIEW.md`. Open decisions from it:
     - `factory-rules` and `factory-copy-review` are not loaded by any lane. **Done 16 Dec 2026:** build, QA and review
       require `factory-rules`, QA requires `factory-copy-review`, and a ❌ from either fails QA (FBR-23, FNFR-94).
       Not checked yet: a real lane run against an adopter's rules.
     - Two contradictions in the QA iteration preamble.
8. Not verified: a fresh ZITADEL init with the renamed dev instance, and
   `factory-run-trigger.sh` reaching the crews end to end.
