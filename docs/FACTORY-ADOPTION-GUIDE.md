# SoulTech Factory Adoption Guide

> For developers and AI agents setting up factory delivery pipeline in product repos

## What is the Factory?

The **SoulTech Factory** is a delivery pipeline that turns business requests into tested PRs. It provides:

- **Autonomous developer pipeline**: spec → code → QA → review → merge
- **Multi-host support**: Works with Claude, Codex, OpenCode via shared `.agents/` tree
- **Guard hooks**: Prevents secrets in commits, destructive operations, unauthorized pushes
- **GitHub integration**: Project board automation, PR management, issue tracking
- **Automatic updates**: Factory improvements flow to all product repos via symlinks

## Quick Start

### 1. Prerequisites

```bash
# Install factory (factory CLI)
cd ~/Consulting/SoulTech/soultech-factory/factory-cli
cargo build --release
sudo ln -sf $(pwd)/target/release/factory-cli /usr/local/bin/factory

# Verify installation
factory --version
which factory  # should show /usr/local/bin/factory

# Start factory infrastructure (if running console locally)
cd ~/Consulting/SoulTech/soultech-factory
docker compose up -d
```

### 2. Adopt Factory in Your Repo

```bash
# From any directory
factory factory-adopt /path/to/your-product-repo --factory-dir ~/Consulting/SoulTech/soultech-factory

# Or with environment variable
export FACTORY_DIR=~/Consulting/SoulTech/soultech-factory
factory factory-adopt /path/to/your-product-repo
```

**What this does:**
- Creates `.agents/{bin,skills,workflows,hooks}` shared tree
- Symlinks 28 factory scripts from factory repo → `.agents/bin/`
- Symlinks 15+ factory skills from factory repo → `.agents/skills/`
- Creates `.claude/bin/` and `.claude/skills/` symlinks → `.agents/`
- Merges 6 guard hooks into `.claude/settings.json`
- Auto-detects multiple hosts (`.codex/`, `.opencode/` if present)

### 3. Verify Setup

```bash
cd /path/to/your-product-repo

# Check structure
ls -la .agents/
ls -la .claude/bin/ | grep factory | head -5
ls -la .claude/skills/ | grep factory

# Test a factory script
.claude/bin/factory-status.py

# Test a factory skill (from Claude Code)
/factory-board status
```

## Architecture: Multi-Host Pattern

```
factory repo
    ↓ (absolute symlinks)
.agents/
  ├── bin/factory-*.sh           → factory/scripts/
  ├── skills/factory-*/          → factory/skills/
  └── workflows/factory-wave.js  → factory/workflows/
    ↓ (relative symlinks)
.claude/
  ├── bin/factory-*.sh           → ../../.agents/bin/
  └── skills/factory-*/          → ../../.agents/skills/
.codex/        (if exists)
  ├── bin/factory-*.sh           → ../../.agents/bin/
  └── skills/factory-*/          → ../../.agents/skills/
.opencode/     (if exists)
  ├── bin/factory-*.sh           → ../../.agents/bin/
  └── skills/factory-*/          → ../../.agents/skills/
```

**Benefits:**
- One source of truth (factory repo)
- Updates flow automatically via symlinks
- All AI hosts share the same infrastructure
- No duplicate skill files or scripts

## Available Factory Skills

| Skill | Purpose | Usage |
|-------|---------|-------|
| `/factory-board` | Autonomous GitHub Project pipeline | `/factory-board run` |
| `/factory-build` | Turn spec cards into code | Auto-invoked by board |
| `/factory-qa` | Test PRs (unit, integration, E2E) | Auto-invoked by board |
| `/factory-review` | Review PRs before merge | Auto-invoked by board |
| `/factory-collect` | Gather bugs from logs, PRs, Sentry | `/factory-collect` |
| `/factory-adopt` | Adopt factory in a new repo | `/factory-adopt /path/to/repo` |

### Product-Specific Skills

After adoption, you'll also have access to:
- `/factory-rules` — Non-negotiable rules across all products
- `/factory-spec` — Generate spec cards from requirements
- `/factory-launch` — Create launch content (es-419)
- `/[repo-name]` — Repo-specific profile skill

## Common Workflows

### Setting Up Factory Board

The factory board is a GitHub Project that manages your delivery pipeline.

**Manual setup (recommended first time):**
```bash
cd /path/to/your-product-repo

# Interactive wizard
/factory-board onboard
```

**What you'll configure:**
- GitHub org/repo (e.g., `soultech-OS/your-repo`)
- GitHub Project number (create on GitHub first)
- Base branch (usually `main`)
- Column names (Backlog, Ready, Building, QA, Review, Blocked, Done)
- Merge policy (human review for money/auth/schema changes)

**Result:** `.claude/factory-board/configs/your-repo.json`

### Running the Factory Board

```bash
# Check status
/factory-board status

# Run autonomous delivery loop
/factory-board run

# Stop the loop
/factory-board stop
```

**The loop does:**
1. Picks a card from "Ready" column
2. Calls `/factory-build` to implement it
3. Moves to "QA", runs `/factory-qa`
4. Moves to "Review", runs `/factory-review`
5. If approved → merges; if blocked → "Blocked" with comment
6. Repeats for next card

### Creating Spec Cards

```bash
# Generate spec cards from planning docs
/factory-spec

# Or manually create issues with these labels:
# - feature / bug / qa
# - Add to your GitHub Project "Ready" column
```

### Collecting Technical Debt

```bash
# Scan for bugs, TODOs, and issues
/factory-collect
```

## Updating When Factory Changes

**No action needed!** Updates flow automatically via symlinks.

After factory updates (like the factory-board → factory rename):

```bash
# Re-adopt to pick up new structure
factory factory-adopt /path/to/your-product-repo

# Clean up old references (if renaming occurred)
cd /path/to/your-product-repo
find .claude/bin -type l -name "factory-board-*" -delete
find .claude/skills -type l -name "super-*" -delete
mv .claude/factory-board .claude/factory-board 2>/dev/null || true
```

## Guard Hooks

Factory adoption adds these safety hooks to `.claude/settings.json`:

| Hook | Prevents |
|------|----------|
| `guard-secrets` | Committing `.env`, credentials, PEM keys |
| `guard-key-literals` | Hardcoded API keys, tokens in code |
| `guard-worktree-path` | Writing outside project directory |
| `guard-delete-outside` | Deleting files outside project |
| `guard-protected-push` | Force-pushing to main/master |
| `guard-merge-without-review` | Merging without approval |

**To bypass a hook temporarily** (use sparingly):
```bash
export GATEGUARD_BYPASS=guard-secrets
git commit -m "..."
unset GATEGUARD_BYPASS
```

## Troubleshooting

### `factory: command not found`

```bash
# Add to ~/.zshrc or ~/.bashrc
export PATH="/usr/local/bin:$PATH"

# Or rebuild and symlink
cd ~/Consulting/SoulTech/soultech-factory/factory-cli
cargo build --release
sudo ln -sf $(pwd)/target/release/factory-cli /usr/local/bin/factory
```

### Factory scripts not found

```bash
# Check symlinks
ls -la .agents/bin/ | grep factory | head -5

# Re-adopt if broken
factory factory-adopt . --factory-dir ~/Consulting/SoulTech/soultech-factory
```

### `/factory-board` skill not found

```bash
# Check skill symlinks
ls -la .claude/skills/factory-board

# Should point to: ../../.agents/skills/factory-board
# Which points to: ~/Consulting/SoulTech/soultech-factory/skills/factory-board

# Re-adopt if missing
factory factory-adopt . --factory-dir ~/Consulting/SoulTech/soultech-factory
```

### GitHub Project not connecting

```bash
# Verify config
cat .claude/factory-board/configs/*.json | jq '.project'

# Should have:
# {
#   "owner": "soultech-OS",
#   "number": 2,
#   "title": "Your Board Name"
# }

# Test GitHub access
gh project field-list 2 --owner soultech-OS
```

### Hook blocking legitimate operation

```bash
# Temporarily bypass (be careful!)
export GATEGUARD_BYPASS=hook-name
# ... run your command ...
unset GATEGUARD_BYPASS

# Or add path to exempt globs in .claude/settings.json:
# "env": {
#   "GATEGUARD_EXEMPT_GLOBS": "path/to/exempt/**"
# }
```

## For Agent Developers

### Using Factory Skills from Code

```javascript
// Invoke factory-board from an agent
Agent({
  name: "board-runner",
  prompt: "Run /factory-board run to start autonomous delivery",
  subagent_type: "coder",
  run_in_background: true
})

// Or use factory CLI directly
Bash({ command: "factory factory-adopt /path/to/repo" })
```

### Extending Factory Skills

```bash
# Create custom skill that uses factory
mkdir -p .claude/skills/my-custom-skill
cat > .claude/skills/my-custom-skill/SKILL.md << 'EOF'
# My Custom Skill

Uses factory infrastructure for custom workflows.

## Implementation

Load factory-board skill first:
- `/factory-board status` to check state
- Then execute custom logic
EOF
```

### Reading Factory State

```bash
# Check factory board status
cat .claude/factory-board/active  # Current config slug
ls .claude/factory-board/configs/ # Available configs
cat .claude/factory-board/inflight/*.json  # In-progress cards

# Parse with Python
python3 << 'EOF'
import json
from pathlib import Path

config = json.loads(Path('.claude/factory-board/configs/repo.json').read_text())
print(f"Board: {config['project']['title']}")
print(f"Columns: {', '.join(config['columns'])}")
EOF
```

## Best Practices

### For Product Repos

1. **Keep factory-board config in git** — `.claude/factory-board/configs/*.json`
2. **Don't commit factory-board state** — `active`, `inflight/`, `cache/` (already in .gitignore)
3. **Use repo-specific skills** — Create `.claude/skills/[repo-name]/` for custom rules
4. **Follow lane conventions** — Mark PRs with `Lane: green/yellow/red`

### For Factory Repo Maintainers

1. **Preserve factory exit codes** — Scripts use semantic exit codes (7=human merge, 8=needs-you, 9=verify config)
2. **Keep scripts under 500 lines** — Split before hitting 500
3. **Test before renaming** — Renames break symlinks; re-adoption needed
4. **Document in CLAUDE.md** — Keep the central docs up-to-date

## Getting Help

- **Factory docs:** `~/Consulting/SoulTech/soultech-factory/docs/`
- **Skill docs:** `.claude/skills/factory-board/references/*.md`
- **Issues:** Create issue in `soultech-OS/soultech-factory`
- **Ask an agent:** Load `/factory-board` skill and ask questions

## Next Steps

After adoption:

1. ✅ Set up factory board: `/factory-board onboard`
2. ✅ Create spec cards: `/factory-spec` or manually in GitHub
3. ✅ Run autonomous loop: `/factory-board run`
4. ✅ Monitor progress: `/factory-board status`
5. ✅ Collect technical debt: `/factory-collect`

Happy shipping! 🚀
