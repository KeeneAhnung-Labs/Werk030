#!/usr/bin/env bash
# factory-board installer.
# Copies skills/, scripts/, workflows/ and the guard hooks once into the target
# project's shared .agents/ tree, links them into each agent host's folder, and
# merges the hook settings into .claude/settings.json (backed up first, never duplicated).
#
# Usage:
#   ./install.sh [--no-hooks] [--no-helpers] [--protect-main] [--hosts claude,codex,opencode,cursor,gemini,vibe,droid,omp] [--dry-run] [target-project-dir]
# --dry-run lists what a run would add or change in .agents/ and writes nothing.
# The lanes need Matt Pocock's helper skills (mattpocock/skills). Any that are missing are added
# to the repo with npx, so every dev gets them with the clone. --no-helpers (or FACTORY_NO_HELPERS=1)
# skips that step.
# Defaults to the current working directory. --no-hooks skips the guard hooks
# and leaves settings.json untouched. --protect-main also wires the opt-in
# guard that blocks direct and force pushes to main/master/base_branch; with
# --no-hooks it installs that one guard alone. --hosts (or --hosts=…) adds host
# folders to link; .claude/ is always linked. The installer asks nothing:
# factory-board onboard asks the questions (protect main is one of them).
#
# Layout: .agents/{skills/<skill>,bin,workflows,hooks} hold the files. Each host
# folder (.claude/ always; .codex/ and .opencode/ when that folder already exists,
# a config "host" key names it, factory-board-host.sh reports it, or --hosts asks)
# gets one link per skill under skills/ and one link per file under bin/,
# workflows/ and hooks/. Nothing that is not factory-board's is touched. Where a
# link cannot be made (Windows without symlink rights) the file is copied.
# Settings and run state (.claude/settings.json, .claude/factory-board/) stay put.
# Cursor, Gemini CLI, Mistral Vibe, Factory Droid and omp read .agents/skills themselves, so
# they get no links. Their only per-host file is MCP config: a repo that keeps its servers in
# .agents/mcp.json gets them written into .mcp.json and each host's own file
# (scripts/factory-mcp.py), for the hosts above plus any of .cursor/ .gemini/ .vibe/ .factory/
# that already exists or --hosts names.
#
# Output is grouped with emojis, one line per group of files (failures still name
# the file). Environment: FACTORY_QUIET_NEXT=1 prints only the "🔧 installing"
# group — get.sh sets it and prints its own header and summary around it.
#
# An older factory-board already in the target (a different skills/factory-board/VERSION,
# or one with no VERSION) is recorded in .claude/factory-board/upgrade.json
# {from, to, added_skills}; onboard's 🔍 Checks finishes the upgrade and lists it.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOKS=1
HELPERS=1
[ -z "${FACTORY_NO_HELPERS:-}" ] || HELPERS=0
PROTECT=0
DRY=0
TARGET=""
ASKED_HOSTS=""
want_hosts=0
for arg in "$@"; do
  if [ "$want_hosts" -eq 1 ]; then ASKED_HOSTS="$ASKED_HOSTS,$arg"; want_hosts=0; continue; fi
  case "$arg" in
    --no-hooks) HOOKS=0 ;;
    --no-helpers) HELPERS=0 ;;
    --protect-main) PROTECT=1 ;;
    --dry-run) DRY=1 ;;
    --hosts) want_hosts=1 ;;
    --hosts=*) ASKED_HOSTS="$ASKED_HOSTS,${arg#--hosts=}" ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    -*) echo "unknown option: $arg" >&2; exit 64 ;;
    *) TARGET="$arg" ;;
  esac
done
[ "$want_hosts" -eq 0 ] || { echo "--hosts needs a list, e.g. --hosts claude,codex" >&2; exit 64; }
TARGET="${TARGET:-$PWD}"

# Primary: the board and its lanes (spec and launch included), the rules and copy review they work to,
# and agent messages. Secondary: standalone helpers the lanes can call (visual, git-sync,
# ui-refine-loop, pr-security-review). Worktree cleanup (cleanup-wt) is a hook, not a skill: it ships
# with the guard hooks below. Stack-specific skills are added by hand; a re-install refreshes them.
PRIMARY_SKILLS="factory-board factory-build factory-qa factory-review factory-collect factory-spec factory-launch factory-rules factory-copy-review agent-messages"
SECONDARY_SKILLS="visual git-sync ui-refine-loop pr-security-review"

if [ ! -d "$TARGET" ]; then
  echo "target directory not found: $TARGET" >&2
  exit 64
fi

# Hosts: claude always; codex/opencode when asked, configured or detected.
# MCP_HOSTS: hosts that read .agents/skills natively and only need their MCP file written.
HOSTS="claude"
MCP_HOSTS=""
add_host() { case " $HOSTS " in *" $1 "*) ;; *) HOSTS="$HOSTS $1" ;; esac; }
add_mcp_host() { case " $MCP_HOSTS " in *" $1 "*) ;; *) MCP_HOSTS="$MCP_HOSTS $1" ;; esac; }
for h in $(echo "$ASKED_HOSTS" | tr ',' ' '); do
  case "$h" in
    claude|codex|opencode) add_host "$h" ;;
    cursor|gemini|vibe|droid) add_mcp_host "$h" ;;
    omp) ;;  # reads .agents/skills and .mcp.json, which every install already covers
    *) echo "unknown host: $h (use claude, codex, opencode, cursor, gemini, vibe, droid or omp)" >&2; exit 64 ;;
  esac
done
for h in codex opencode; do [ ! -d "$TARGET/.$h" ] || add_host "$h"; done
for h in cursor gemini vibe; do [ ! -d "$TARGET/.$h" ] || add_mcp_host "$h"; done
[ ! -d "$TARGET/.factory" ] || add_mcp_host droid
for h in $(python3 - "$TARGET/.claude/factory-board/configs" <<'PY'
import glob, json, os, sys
for p in sorted(glob.glob(os.path.join(sys.argv[1], "*.json"))):
    try:
        h = json.load(open(p)).get("host")
    except Exception:
        continue
    if h in ("codex", "opencode"):
        print(h)
PY
); do add_host "$h"; done
# host detection removed (the factory runs Claude Code only)

QUIET="${FACTORY_QUIET_NEXT:-}"
PACK_VERSION="$(tr -d '[:space:]' < "$REPO_ROOT/VERSION" 2>/dev/null || echo '?')"
SHARED="$TARGET/.agents"

# A re-install also refreshes every other factory skill the repo already has (factory-spec,
# factory-rules, gsd-bridge, ...), so one update brings all of them current. The glob skips dot folders.
for d in "$REPO_ROOT"/skills/*/; do
  s="$(basename "$d")"
  case " $PRIMARY_SKILLS $SECONDARY_SKILLS " in *" $s "*) continue ;; esac
  if [ -d "$SHARED/skills/$s" ]; then SECONDARY_SKILLS="$SECONDARY_SKILLS $s"; fi
done

SCRIPTS="factory-project-verifier.py factory-skills-ready.py factory-skills-ready-codex.py factory-calibration.py factory-verification-ready.py factory-github-read.py factory-collect-state.py factory-gh-guard.sh factory-host.sh factory-card.sh factory-status.py factory-status-render.py factory-wave-plan.sh factory-lane.sh factory-deps.sh factory-preflight.sh factory-merge-gate.sh factory-merge-policy.py factory-approval.py factory-env-check.sh factory-agents-md.py factory-settings.py factory-setup.py factory-setup-common.py factory-setup-board.py factory-usage.sh factory-throttle.sh factory-pr-body.sh factory-review-file-refactor.sh factory-qa-file-bug.sh factory-stop.sh factory-notify.sh factory-mcp.py factory"
WORKFLOWS="factory-wave.js ui-refine-loop.js bug-finder.js test-generator.js impact-analyzer.js"
HOOK_FILES=""
if [ "$HOOKS" -eq 1 ]; then
  # hooks/*.py only: hooks/dev/ holds gates for repos that author skills, never installed.
  for h in "$REPO_ROOT"/hooks/*.py; do [ -f "$h" ] && HOOK_FILES="$HOOK_FILES $(basename "$h")"; done
elif [ "$PROTECT" -eq 1 ]; then
  HOOK_FILES="guard-protected-push.py"
fi

# Record an upgrade BEFORE the copy overwrites the old VERSION. An install made
# before .agents/ existed keeps its VERSION under .claude/skills/factory-board.
PREV_VERSION=""
for d in "$SHARED/skills/factory-board" "$TARGET/.claude/skills/factory-board"; do
  if [ -d "$d" ]; then
    PREV_VERSION="$(tr -d '[:space:]' < "$d/VERSION" 2>/dev/null || echo 'older')"
    [ -n "$PREV_VERSION" ] || PREV_VERSION="older"
    break
  fi
done
# Matt Pocock's helper skills the lanes route to (skills-ready's REGISTRY); a run halts without
# them. Only the missing ones are added: a project's own skill of the same name is never replaced.
HELPER_SKILLS="tdd diagnosing-bugs implement codebase-design code-review domain-modeling ask-matt"
MISSING_HELPERS=""
if [ "$HELPERS" -eq 1 ]; then
  for s in $HELPER_SKILLS; do
    [ -e "$SHARED/skills/$s" ] || [ -e "$TARGET/.claude/skills/$s" ] || MISSING_HELPERS="$MISSING_HELPERS $s"
  done
fi

ADDED_SKILLS=""
if [ -n "$PREV_VERSION" ]; then
  for skill in $PRIMARY_SKILLS $SECONDARY_SKILLS; do
    [ -e "$SHARED/skills/$skill" ] || [ -e "$TARGET/.claude/skills/$skill" ] || ADDED_SKILLS="$ADDED_SKILLS $skill"
  done
fi


# A shared settings file that names one machine's home folder breaks on every other machine. Said on
# every run until fixed; the path itself is not printed, so it cannot be pasted into a PR from here.
if [ -f "$TARGET/.claude/settings.json" ] && ! git -C "$TARGET" check-ignore -q .claude/settings.json 2>/dev/null; then
  n=$(grep -cE '(/Users|/home)/[^/"[:space:]]+/' "$TARGET/.claude/settings.json" || true)
  [ "$n" -eq 0 ] || echo "   ! .claude/settings.json: $n line(s) name a path in one machine's home folder — use \$CLAUDE_PROJECT_DIR or a command on PATH"
fi

# --dry-run: name what a run would add (+) or change (~) in .agents/, then stop before any write.
if [ "$DRY" -eq 1 ]; then
  echo "🔎 dry run: nothing is written"
  changes=0
  compare() {
    if [ ! -e "$3" ]; then echo "   + $1"; changes=$((changes + 1))
    elif ! diff -rq "$2" "$3" >/dev/null 2>&1; then echo "   ~ $1"; changes=$((changes + 1)); fi
  }
  for s in $PRIMARY_SKILLS $SECONDARY_SKILLS; do
    if [ -d "$REPO_ROOT/skills/$s" ]; then compare "skills/$s" "$REPO_ROOT/skills/$s" "$SHARED/skills/$s"; fi
  done
  for f in $SCRIPTS; do
    if [ -f "$REPO_ROOT/scripts/$f" ]; then compare "bin/$f" "$REPO_ROOT/scripts/$f" "$SHARED/bin/$f"; fi
  done
  if [ -x "$REPO_ROOT/factory-cli/target/release/factory" ]; then
    compare "bin/factory" "$REPO_ROOT/factory-cli/target/release/factory" "$SHARED/bin/factory"
  fi
  for f in $WORKFLOWS; do
    if [ -f "$REPO_ROOT/workflows/$f" ]; then compare "workflows/$f" "$REPO_ROOT/workflows/$f" "$SHARED/workflows/$f"; fi
  done
  for f in $HOOK_FILES; do compare "hooks/$f" "$REPO_ROOT/hooks/$f" "$SHARED/hooks/$f"; done
  for s in $MISSING_HELPERS; do echo "   + skills/$s (mattpocock/skills, via npx)"; changes=$((changes + 1)); done
  echo "   $changes to add or update; host links and settings are re-checked on a real run"
  exit 0
fi

[ -n "$QUIET" ] || echo "🧩 factory-board $PACK_VERSION → $TARGET"
echo "🔧 installing"

# Resolve all skill paths before replacing anything. A destination can contain
# the pack (or a linked source skill); clearing it would destroy our input.
# A destination inside its source would instead recursively copy into itself.
python3 - "$REPO_ROOT" "$TARGET" "$HOSTS" $PRIMARY_SKILLS $SECONDARY_SKILLS <<'PY'
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
target = Path(sys.argv[2])
folders = [".agents"] + ["." + h for h in sys.argv[3].split()]
for skill in sys.argv[4:]:
    src = (root / "skills" / skill).resolve()
    for folder in folders:
        dest = (target / folder / "skills" / skill).resolve()
        if src == dest:
            continue
        if dest == root or dest in root.parents or dest in src.parents or src in dest.parents:
            sys.exit(f"    ✗ refusing to install {skill}: source and destination overlap ({dest})")
PY

mkdir -p "$SHARED/skills" "$SHARED/bin" "$SHARED/workflows"

# Copy one skill into dest. A project may keep the real skill directories
# elsewhere and symlink them in — a layout some repos use to share one tree
# between agent hosts. `cp -R src dest/` fails outright on such a target ("Not a
# directory"), so resolve the link and write to where it actually points. That
# keeps the project's chosen layout instead of replacing it with a plain copy.
# Returns 1 when the skill was skipped.
install_skill() {
  local skill="$1" dest="$2" note="" resolved
  if [ -L "$dest" ]; then
    # `cd -P` walks the link to its physical target in one step. Do NOT rebuild
    # the path from `readlink` output: `cd ""` SUCCEEDS in bash, so an empty
    # readlink silently leaves you in the parent, and the rm below then empties
    # the skills folder instead of one skill. That is not hypothetical — it deleted
    # 190 entries on a real repo on 2026-08-20 before this comment existed.
    resolved=$(cd -P "$dest" 2>/dev/null && pwd) || resolved=""
    if [ -z "$resolved" ]; then
      echo "    ✗ $skill is a symlink pointing nowhere — skipping rather than replacing it" >&2
      return 1
    fi
    dest="$resolved"
    note=" (via symlink → ${resolved#$TARGET/})"
  fi

  # Belt and braces: whatever the resolution produced, it must be a path ENDING
  # in this skill's own name. Anything else is a bug in the line above, and the
  # blast radius of being wrong here is the user's entire skills tree.
  case "$dest" in
    */"$skill") : ;;
    *) echo "    ✗ refusing to write $skill: resolved to '$dest', which is not a $skill directory" >&2
       return 1 ;;
  esac

  # A self-vendored project can expose this very source through one or more
  # links. There is nothing to copy in that case; clearing dest erases src too.
  if [ "$REPO_ROOT/skills/$skill" -ef "$dest" ]; then
    echo "   ✓ $skill already uses the source directory"
    return 0
  fi

  # Replace the contents, not the directory itself, so a symlink stays a symlink.
  mkdir -p "$dest"
  rm -rf "${dest:?}/"* 2>/dev/null || true
  cp -R "$REPO_ROOT/skills/$skill/." "$dest/"
  [ -z "$note" ] || echo "   ✓ $skill$note"
}

# File destinations can be links into the pack too. -ef follows symlinks and
# also recognizes hard links, so cp never tries to overwrite its own input.
copy_file() {
  if [ ! "$1" -ef "$2" ]; then
    cp "$1" "$2"
  fi
}

# Relative path from a host folder (physical) to the shared folder, so links
# survive a moved or freshly cloned project. Prints e.g. ../../.agents/skills.
relpath() {
  python3 - "$1" "$2" <<'PY'
import os, sys
print(os.path.relpath(os.path.realpath(sys.argv[1]), os.path.realpath(sys.argv[2])))
PY
}

COPIED=0
# Point <host>/<group>/<name> at .agents/<group>/<name>. Already resolving there
# (a link, or a whole folder linked into .agents/) → nothing to do. A user's own
# link elsewhere → keep it and write through it, as before .agents/ existed.
# factory-board's own real file or directory → replaced by the link.
link_entry() {
  local host="$1" group="$2" name="$3" src_in_pack="$4" kind="$5" rel="$6"
  local shared="$SHARED/$group/$name" dest="$TARGET/.$host/$group/$name"
  [ -e "$shared" ] || return 0
  [ "$dest" -ef "$shared" ] && return 0
  if [ -L "$dest" ]; then
    if [ "$kind" = dir ]; then install_skill "$name" "$dest" || true
    elif [ ! "$dest" -ef "$src_in_pack" ]; then copy_file "$src_in_pack" "$dest"
    fi
    return 0
  fi
  case "$dest" in "$TARGET/.$host/$group/$name") : ;; *) return 0 ;; esac
  rm -rf "${dest:?}"
  ln -s "$rel/$name" "$dest" 2>/dev/null && return 0
  COPIED=1
  if [ "$kind" = dir ]; then mkdir -p "$dest" && cp -R "$shared/." "$dest/"; else cp "$shared" "$dest"; fi
}

for skill in $PRIMARY_SKILLS $SECONDARY_SKILLS; do
  if [ ! -d "$REPO_ROOT/skills/$skill" ]; then
    echo "    ✗ missing $skill in repo — skipping" >&2
    continue
  fi
  install_skill "$skill" "$SHARED/skills/$skill" || true
done

for script in $SCRIPTS; do
  if [ -f "$REPO_ROOT/scripts/$script" ]; then
    copy_file "$REPO_ROOT/scripts/$script" "$SHARED/bin/$script"
    chmod +x "$SHARED/bin/$script"
  fi
done
# Copy factory binary so installed script shims can find it (box 0.5)
_FACTORY_CLI="$REPO_ROOT/factory-cli/target/release/factory"
[ -x "$_FACTORY_CLI" ] && copy_file "$_FACTORY_CLI" "$SHARED/bin/factory" && chmod +x "$SHARED/bin/factory" || true
unset _FACTORY_CLI
for wf in $WORKFLOWS; do
  if [ -f "$REPO_ROOT/workflows/$wf" ]; then
    copy_file "$REPO_ROOT/workflows/$wf" "$SHARED/workflows/$wf"
  fi
done

if [ -n "$HOOK_FILES" ]; then
  mkdir -p "$SHARED/hooks"
  for h in $HOOK_FILES; do
    copy_file "$REPO_ROOT/hooks/$h" "$SHARED/hooks/$h"
    chmod +x "$SHARED/hooks/$h"
  done
fi

GROUPS_="skills bin workflows"
[ -z "$HOOK_FILES" ] || GROUPS_="$GROUPS_ hooks"
LINKED=""
for host in $HOSTS; do
  LINKED="${LINKED:+$LINKED, }.$host"
  for group in $GROUPS_; do
    mkdir -p "$TARGET/.$host/$group"
    rel=$(relpath "$SHARED/$group" "$TARGET/.$host/$group")
    case "$group" in
      skills) for skill in $PRIMARY_SKILLS $SECONDARY_SKILLS; do
                link_entry "$host" skills "$skill" "$REPO_ROOT/skills/$skill" dir "$rel"; done ;;
      bin) for script in $SCRIPTS; do link_entry "$host" bin "$script" "$REPO_ROOT/scripts/$script" file "$rel"; done ;;
      workflows) for wf in $WORKFLOWS; do link_entry "$host" workflows "$wf" "$REPO_ROOT/workflows/$wf" file "$rel"; done ;;
      hooks) for h in $HOOK_FILES; do link_entry "$host" hooks "$h" "$REPO_ROOT/hooks/$h" file "$rel"; done ;;
    esac
  done
done
if [ "$COPIED" -eq 1 ]; then
  echo "   ✓ skills, scripts and workflows → .agents/ (copied into $LINKED: no symlinks here)"
else
  echo "   ✓ skills, scripts and workflows → .agents/ (linked from $LINKED)"
fi

# MCP servers: .agents/mcp.json → each host's own config file. Prints nothing when there is none.
# shellcheck disable=SC2086
python3 "$REPO_ROOT/scripts/factory-mcp.py" "$TARGET" $HOSTS $MCP_HOSTS || echo "   ! MCP configs not written"

# Never fails the install: a missing helper is named with the command, and skills-ready says it again.
if [ -n "$MISSING_HELPERS" ]; then
  HELPER_FLAGS=""
  for s in $MISSING_HELPERS; do HELPER_FLAGS="$HELPER_FLAGS --skill $s"; done
  HELPER_CMD="npx -y skills@latest add mattpocock/skills$HELPER_FLAGS -a claude-code -y"
  if ! command -v npx >/dev/null 2>&1; then
    echo "   ! helper skills missing:$MISSING_HELPERS — install Node, then run in the repo: $HELPER_CMD"
  elif (cd "$TARGET" && bash -c "$HELPER_CMD") </dev/null >/dev/null 2>&1; then
    echo "   🧰 helper skills (mattpocock/skills):$MISSING_HELPERS — commit them so every dev has them"
  else
    echo "   ! helper skills not installed:$MISSING_HELPERS — run in the repo: $HELPER_CMD"
  fi
fi

SETTINGS_PY="$REPO_ROOT/scripts/factory-settings.py"
# Stdlib-only merge (scripts/factory-settings.py): keeps every existing key
# and hook, adds each guard command once per event + matcher, backs the file up
# before writing, and leaves an invalid settings.json untouched (exit 2).
# Prints one summary word for the settings line; the helper's own lines (an
# invalid-JSON refusal) go to stderr untouched.
merge_settings() {
  local had=0 res rc=0
  [ -f "$TARGET/.claude/settings.json" ] && had=1
  res=$(python3 "$SETTINGS_PY" hooks "$TARGET/.claude/settings.json" "$@" 2>&1) || rc=$?
  if [ "$rc" -eq 2 ]; then printf '%s\n' "$res" >&2; echo "not valid JSON — left untouched"
  elif echo "$res" | grep -q "already present"; then echo "already present"
  elif [ "$had" -eq 1 ]; then echo "backup kept"
  else echo "new file"; fi
}

if [ "$HOOKS" -eq 1 ]; then
  # hooks/_*.py are helper modules a hook loads (copied above), not guards to count.
  n=0; for h in $HOOK_FILES; do case "$h" in _*) ;; *) n=$((n + 1)) ;; esac; done
  SNIPPETS="$REPO_ROOT/hooks/settings-snippet.json"
  if [ "$PROTECT" -eq 1 ]; then SNIPPETS="$SNIPPETS $REPO_ROOT/hooks/settings-protect-main.json"; fi
  # shellcheck disable=SC2086
  echo "   🛡️  $n guard hooks → .claude/settings.json ($(merge_settings $SNIPPETS))"
elif [ "$PROTECT" -eq 1 ]; then
  # --no-hooks --protect-main: the one guard asked for, nothing else. This is the
  # command onboard names when its protect-main question finds no guard script.
  echo "   🛡️  --no-hooks: only the push guard → .claude/settings.json ($(merge_settings "$REPO_ROOT/hooks/settings-protect-main.json"))"
else
  echo "   ⏭️  guard hooks skipped (--no-hooks)"
fi

# AGENTS.md: a re-install refreshes the managed factory-board block and touches
# nothing outside its markers. No block yet → onboard writes it (with consent).
if [ -f "$TARGET/AGENTS.md" ] && grep -q '^<!-- factory-board:begin' "$TARGET/AGENTS.md"; then
  python3 "$REPO_ROOT/scripts/factory-agents-md.py" block --root "$TARGET" \
    --template "$REPO_ROOT/skills/factory-board/references/agents-md-block.md" \
    --version "$PACK_VERSION" >/dev/null 2>&1 \
    && echo "   📜 AGENTS.md: factory-board block refreshed" \
    || echo "   ! AGENTS.md: couldn't refresh the factory-board block — onboard repairs it"
fi
# Hints about the team's own files: on a first install or a new version, not on every update.
if [ "$PREV_VERSION" != "$PACK_VERSION" ]; then
  if [ -f "$TARGET/CLAUDE.md" ] && ! grep -m1 -v '^[[:space:]]*$' "$TARGET/CLAUDE.md" | grep -qx '@AGENTS.md'; then
    echo "   ! CLAUDE.md holds its own rules — onboard offers a merge"
  fi
  if [ -f "$TARGET/AGENTS.md" ] && ! grep -qF '### 17 · AI-first artifacts' "$TARGET/AGENTS.md"; then
    echo "   ! AGENTS.md has no rule 17 (AI-first artifacts) — copy it from the factory's AGENTS.md"
  fi
fi

# Upgrade record for onboard's 🔍 Checks (it migrates config, labels, columns).
if [ -n "$PREV_VERSION" ] && [ "$PREV_VERSION" != "$PACK_VERSION" ]; then
  mkdir -p "$TARGET/.claude/factory-board"
  python3 - "$TARGET/.claude/factory-board/upgrade.json" "$PREV_VERSION" "$PACK_VERSION" $ADDED_SKILLS <<'PY'
import json, sys, time
path, frm, to, added = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
try:
    old = json.load(open(path))
except Exception:
    old = {}
rec = {"from": old.get("from", frm), "to": to, "added_skills": sorted(set(old.get("added_skills", []) + added)),
       "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
json.dump(rec, open(path, "w"), indent=2)
PY
  echo "   ⬆️  upgrade from $PREV_VERSION — onboard finishes it (config, labels, columns)"
fi

if [ -z "$QUIET" ]; then
  echo "🎉 factory-board $PACK_VERSION is installed"
  echo "👉 next: open Claude Code here and run /factory-board onboard"
fi
