# Coding Conventions

**Analysis Date:** 2026-11-30

The authoritative rules live in `AGENTS.md` ("The hard rules", "Console rules", "Workers rules", "Crews rules", "`factory` CLI rules"). This file shows how the code applies them, and where it doesn't.

## Naming Patterns

**Files:**
- Console API routes use Nitro file routing with method suffixes: `console/server/api/orgs/[slug]/requests/business.post.ts`, `console/server/api/health.get.ts`. Dynamic segments are `[slug]`, `[id]`.
- Console utils and workers are kebab-case `.ts`: `console/server/utils/github-token.ts`, `console/server/utils/db-errors.ts`, `console/workers/run-token.ts`, `console/workers/nats-pub.ts`.
- Vue components are PascalCase: `console/app/components/FactoryRequestForm.vue`. Pages follow Nuxt routing: `console/app/pages/orgs/[slug]/agents/index.vue`.
- Rust modules are snake_case, one command per file: `factory-cli/src/cmd/merge_gate.rs`, `factory-cli/src/hook/guard_secrets.rs`.
- Python is snake_case: `crews/auth.py`, `crews/crews/spec.py`.
- Lane scripts are kebab-case and `factory-` prefixed: `scripts/factory-card.sh`, `scripts/factory-approval.py`.

**Functions:**
- TS: camelCase verbs (`claimNextRun`, `admissionCheck`, `checkBudget`, `recordBudgetSpend`, `getInstallationToken`, `requireOrgMember`) in `console/workers/queue.ts`, `console/workers/budget.ts`, `console/server/utils/member.ts`.
- Python: snake_case (`sign_message`, `verify_message`, private helpers prefixed `_`, e.g. `_canonical` in `crews/auth.py`).
- Rust: snake_case; test fns prefixed `test_` (`test_deny_dotenv` in `factory-cli/src/hook/guard_secrets.rs`).

**Variables:**
- TS: camelCase locals; SCREAMING_SNAKE module constants (`RUN_TTL_SECONDS` in `console/workers/queue.ts`).
- DB columns: camelCase in Drizzle (`orgId`, `actorId`, `pausedAt`), snake_case in SQL (`org_id`).

**Types:**
- TS: PascalCase interfaces/types, inferred row types exported from `console/server/db/schema.ts` (`import type { Run } from '../server/db/schema'`).
- Request bodies validated with `zod` objects declared at module scope (`const body = z.object({...})`).

## Code Style

**Formatting:**
- No formatter configured for console (no Prettier/Biome/ESLint config in `console/`). Follow the existing style: 2-space indent, single quotes, no semicolons, trailing commas in multi-line literals.
- Python: 4-space indent; `uv run ruff check .` in `crews/` (defaults only; no `pyproject.toml` or `ruff.toml` present).
- Rust: standard `rustfmt` style, edition 2021 (`factory-cli/Cargo.toml`).
- Bash: start with `set -euo pipefail` (`tests/test-card.sh`); the safety runner uses `set -uo pipefail` deliberately so it runs every suite (`tests/run-safety.sh`).

**Linting:**
- TS: type check only via `bun run typecheck` (`nuxt typecheck`, `console/package.json`). `console/tsconfig.json` extends `.nuxt/tsconfig.json`.
- No `any` (AGENTS.md rule 17). Breach: `console/server/utils/member.ts:9` (`db: any`).

## Import Organization

**Order (observed):**
1. Third-party/runtime (`zod`, `drizzle-orm`, `node:crypto`)
2. Local server modules via relative paths (`../../db`, `../../db/schema`, `../../utils/...`)
3. Shared code (`../../../../../shared/attachments`)

Ordering is loose (e.g. `drizzle-orm` imported after local modules in `console/server/api/orgs/[slug]/requests/business.post.ts`). Use `import type` for type-only imports.

**Path Aliases:**
- Server code uses relative paths, not `~`/`#` aliases. Nitro auto-imports `defineEventHandler`, `createError`, `readBody`, `getRequestHeader`, `readRawBody` — do not import them in routes.

## Error Handling

**Route handler pattern (AGENTS.md rule 6, FNFR-04):**
```ts
export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const data = body.safeParse(await readBody(event))
  if (!data.success) throw createError({ status: 422, message: data.error.message })
  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug as string))
    if (!org) throw createError({ status: 404 })
    // ...
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
```
- Check `statusCode`, not `status`: h3 errors expose `statusCode`. 39 sites use `statusCode`; AGENTS.md's example shows `status` and one site in `console/server` still does. Prefer `statusCode`.
- 40 of 45 route files return `{ _degraded: true }`. Exceptions: `console/server/api/health.get.ts`, `console/server/api/auth/login.get.ts`, `console/server/api/auth/callback.get.ts`, `console/server/api/orgs/index.post.ts`, `console/server/api/github/webhook.post.ts`. Wrap new routes; don't copy these.
- Validate bodies with zod `safeParse` before the `try`; return 422 on failure.
- External calls that must not block return a neutral value (`if (!res.ok) return null  // don't block on GitHub search failure`); calls that must succeed throw `createError({ status: 502 })`.
- Workers: catch per item and log, never crash the loop (`syncOrg(id).catch(err => console.error(...))` in `console/workers/github-sync.ts:53`).
- Python: return `False`/an error dict rather than raise at trust boundaries (`verify_message` in `crews/auth.py`); crews return `{"error": "unauthorized", "run_id": ...}`, never 500.
- Rust: `anyhow::Result`; semantic exit codes (7, 8, 9, 64, 78, 79) per AGENTS.md.

**Security comparisons:** `timingSafeEqual` with a length check first (`console/server/api/github/webhook.post.ts` `verifySignature`); `hmac.compare_digest` in Python. Never `==` on signatures.

## Logging

**Framework:** `console` (TS), no logger library. 24 call sites in `console/server` + `console/workers`.

**Patterns:**
- Prefix with a bracketed component: `console.log('[workers] starting')`, `console.error(\`[workers] run ${run.id} error:\`, err instanceof Error ? err.message : err)` (`console/workers/index.ts`).
- Durable, user-visible events go to the append-only `activity` table, not logs (`db.insert(activity).values({ orgId, actorId, action: 'request.business.created', ... })`). Action names are dotted lowercase (`entity.verb`). Never UPDATE/DELETE `activity` (rule 10).

## Comments

**When to Comment:**
- First line of a module states its purpose and the requirement IDs it serves: `// Queue processor: claim → admission → execute → finish (FNFR-21, FNFR-08, FNFR-06)`, `// FBR-10: Business request → GitHub issue`.
- Inline comments explain why and cite IDs: `// Atomic checkout: FOR UPDATE SKIP LOCKED prevents double-claim (FNFR-21)`.
- Test files start with a one-line purpose and the run command (`console/tests/security.test.ts`).
- Cite `FBR-xx`/`FNFR-xx`/`FADR-xx` IDs only if they are defined in `docs/` (see the check in `CLAUDE.md`).

**JSDoc/TSDoc:**
- Rare; block comments used for test matrices (`console/tests/rbac.test.ts`). Python uses one-line docstrings (`crews/auth.py`).

## Function Design

**Size:** Under 50 lines (rule 17); files under 500 lines (rule 16). Console files are all well under (largest `console/server/db/schema.ts`, 269). Closest to the file cap: `factory-cli/src/cmd/impl/skills_ready.py` (488), `factory-cli/src/cmd/impl/status.py` (455), `factory-cli/src/cmd/merge_gate.rs` (448). Split these before adding to them.

**Parameters:** Workers take the DB handle explicitly (`admissionCheck(db, run)`, `claimNextRun(db)`) so tests can inject a testcontainers DB. Routes use `useDb()`.

**Return Values:** Explicit return types on exported functions (`Promise<Run | null>`, `Promise<string | null>`). Admission-style checks return `{ allowed, reason }`.

## Module Design

**Exports:** Routes `export default defineEventHandler(...)`. Utils and workers use named exports. Rust: `mod` per command, wired in `factory-cli/src/cmd/mod.rs` / `run` dispatch and `factory-cli/src/main.rs` clap enum.

**Barrel Files:** None, except `console/server/db` (`useDb`) and `crews/crews/__init__.py`.

**Repo-wide content rules:**
- No market text in code (rule 1): country, currency, language, company/product names come from `orgs.settings`.
- Every query filters by `org_id` (rule 5); scope sub-entities by org, e.g. `and(eq(repoLinks.orgId, org.id), eq(repoLinks.repo, ...))`.
- Code says `factory`, docs say Werk030; env vars are `FACTORY_*`.
- `factory-cli` deps are locked to clap, serde/serde_json, anyhow, regex, globset (rule 12).

---

*Convention analysis: 2026-11-30*
