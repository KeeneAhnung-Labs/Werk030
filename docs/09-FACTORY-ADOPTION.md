---
id: 2026-11-28-factory-adoption
type: guide
title: "SoulTech Factory — Adoption guide for product repos"
created: 2026-11-28
---

# Factory adoption guide

How to onboard a product repo (for example `acme-web`) into the SoulTech Factory pipeline. The factory has two separable layers; you can adopt either or both.

---

## Layer 1 — Pipeline (available now, no VPS needed)

Guard hooks + factory skills + factory-board board automation. Works on any developer machine today.

**Prerequisite:** factory-board must already be set up in the target repo. Run `/factory-board onboard` there first if it isn't.

### Quick start

```bash
# From the factory repo:
/factory-adopt ../acme-web
```

The `/factory-adopt` wizard (5 steps) handles everything:

| Step | What happens |
|---|---|
| 1 Checks | Verifies factory-board is set up, factory postgres is running |
| 2 Skills | Symlinks 16 factory skills into `<repo>/.claude/skills/` |
| 3 Guard hooks | Merges factory guard rules into `<repo>/.claude/settings.json` |
| 4 Org | Creates the org in the factory DB via `scripts/factory-org-bootstrap.sh` |
| 5 Review | Lists what works and what still needs the CTO |

#### Manual alternative

If you prefer to run the steps individually:

```bash
# 1. Link skills + merge guard hooks
FACTORY_DIR="$(pwd)" factory factory-adopt ../acme-web

# 2. Create the org in the factory DB
bash scripts/factory-org-bootstrap.sh acme "Acme" \
  --repo-url "https://github.com/<owner>/acme-web"

# 3. Add installation ID when CTO provides it
bash scripts/factory-org-bootstrap.sh acme "Acme" \
  --repo-url "https://github.com/<owner>/acme-web" \
  --installation-id <id>
```

### What you get after Layer 1

Slash commands available in the product repo:

| Command | What it does |
|---|---|
| `/factory-spec` | Business spec wizard — turns a request into GitHub cards |
| `/factory-launch` | Launch content via crewAI |
| `/factory-copy-review` | Reviews copy and market text against brand rules |
| `/factory-rules` | Factory operating rules for agents working in this repo |
| `/factory-build` | Build lane — takes a card, implements it, opens a PR |
| `/factory-qa` | QA lane — tests a PR |
| `/factory-review` | Review lane + merge gate |
| `/factory-collect` | Triage — finds problems and files them on the board |

Guard hooks active in the repo:
- `factory hook guard-secrets` — blocks commits with potential secrets
- `factory hook guard-key-literals` — blocks hardcoded API key patterns
- `factory hook guard-worktree-path` — blocks agents escaping their worktree
- `factory hook guard-protected-push` — blocks force-pushes to main

---

## Layer 2 — Agent runs (needs factory stack running locally)

Spec generation, launch content, marketing crews. Runs against the factory's local `docker compose` stack.

### Start the factory stack

```bash
# In the factory repo:
docker compose up -d

# Verify everything is up:
docker compose ps
curl http://localhost:3000/api/health     # → {"ok":true}
curl http://localhost:8001/health          # → {"status":"ok","service":"crews"}
```

### Trigger a crew run from CLI

```bash
# Trigger a spec run for the acme org
bash scripts/factory-run-trigger.sh acme spec \
  --repo-url "https://github.com/<owner>/acme-web"

# Watch the crew process it:
docker logs factory-crews-1 --follow
```

Crew types: `spec` | `launch` | `marketing-content` | `marketing-seo`

### View results in the console

After starting the factory stack, open `http://localhost:3000` and log in with:
- Email: `zitadel-admin@zitadel.localhost`
- Password: `RootPassword1!`

Navigate to the org at `/orgs/acme`.

---

## Repo-specific profile skill

Each product repo should have a skill profile in the factory that documents its stack, verify commands, lane defaults, and trust ladder position. These live in `skills/<repo-name>/SKILL.md`.

Existing profiles:
- `skills/<repo-profile>/SKILL.md` — the adopted repo's profile (stack, verify commands, protected paths), kept in the adopter's own repo
- `archive/skills/soultech-marketplace-web/SKILL.md`
- `archive/skills/soultech-marketplace-agents/SKILL.md`

If your repo doesn't have one, create it:

```markdown
---
name: <repo-name>
description: Repo profile for <name>. Load before making any changes to this repo.
---

# <name> — repo profile

**Stack:** <frontend>, <backend>
**Verify commands:** <list>
**Lane defaults:** UI only → Green; new features → Yellow; DB/auth → Red
**Trust ladder:** Step 1 (profile exists)
```

---

## factory binary

The `factory` binary must be available in PATH or at `$FACTORY_DIR/factory-cli/target/debug/factory`.

Build it from source (takes ~30s):
```bash
cd /path/to/soultech-factory/factory-cli && cargo build
# Binary at: target/debug/factory-cli
```

Add to PATH for the current shell:
```bash
export PATH="$PATH:/path/to/soultech-factory/factory-cli/target/debug"
```

Add to PATH permanently (zsh):
```bash
echo 'export PATH="$PATH:/path/to/soultech-factory/factory-cli/target/debug"' >> ~/.zshrc
```

**FNFR-74** (cross-compile CI matrix for macOS arm64 + Linux arm64) is not yet wired — this is a future automation. For now, build from source.

---

## Fresh init checklist (after ZITADEL wipe)

If you wipe the ZITADEL DB (e.g. version migration), re-apply these two SQL patches:

```sql
-- 1. Force v1 login UI (v2 not in v4.20.6 image)
UPDATE projections.instance_features5
SET value = '{"required": false}'
WHERE key = 'login_v2';

-- 2. Register the Factory Console PKCE app
INSERT INTO projections.apps7 (id, name, project_id, creation_date, change_date, resource_owner, instance_id, state, sequence)
SELECT '401438324918583808','Factory Console',id,NOW(),NOW(),resource_owner,instance_id,1,100
FROM projections.apps7 WHERE name = 'Management Console';

INSERT INTO projections.apps7_oidc_configs
  (app_id, instance_id, version, client_id, redirect_uris, response_types, grant_types, application_type, auth_method_type, is_dev_mode, access_token_type, access_token_role_assertion, id_token_role_assertion, id_token_userinfo_assertion, clock_skew, skip_native_app_success_page)
VALUES
  ('401438324918583808',
   (SELECT instance_id FROM projections.apps7 WHERE name='Management Console'),
   0,'401438324918648838',
   '{http://localhost:3000/api/auth/callback}','{0}','{0}',
   1,2,true,0,false,false,false,0,false);
```

Run via: `docker exec factory-zitadel-db-1 psql -U zitadel -d zitadel`

See `memory/feedback-zitadel-dev.md` for the full list of ZITADEL v4.20.6 quirks.

---

## What still needs the CTO

| Item | Needed for |
|---|---|
| GitHub App installation ID per repo | Workers opening PRs automatically in product repos |
| Minga (Hetzner VPS) confirmation | Phase 4.1 — VPS deploy, production stack |
| AWS Bedrock `eu-central-1` access | Phase 4.1 — LLM migration from direct Anthropic |
| Gate G1 decision (D2, D5, Paperclip pilot) | Phase 4.2 — second-org onboarding |
