#!/usr/bin/env python3
"""factory-setup-common.py — constants, small helpers and config migration for factory-setup.py.

Loaded by path from factory-setup.py and factory-setup-board.py (the names have hyphens).
Not a command of its own. Stdlib only.
"""
from __future__ import annotations

import glob
import json
import os
import platform
import re
import shutil
import subprocess
import sys

COLUMNS = ["Backlog", "Ready", "Building", "QA", "Review", "Blocked", "Done"]
HOSTS = ("claude", "codex", "opencode")
LABELS = {
    "qa": ("0e8a16", "Test what exists; skips Building (factory-board)"),
    "bug": ("d73a4a", "Something is broken; built, tested, reviewed (factory-board)"),
    "feature": ("1d76db", "New behaviour; built, tested, reviewed (factory-board)"),
}
# Type labels from older packs and common trackers → the three v3 labels.
OLD_LABELS = {
    "build": "feature", "type:feature": "feature", "kind:feature": "feature", "enhancement": "feature",
    "bug-fix": "bug", "bugfix": "bug", "type:bug": "bug", "kind:bug": "bug",
    "qa-only": "qa", "type:qa": "qa", "kind:qa": "qa",
}
SKILLS = ["factory-board", "factory-build", "factory-qa", "factory-review", "factory-collect", "visual", "git-sync", "ui-refine-loop", "pr-security-review", "factory-rules", "factory-copy-review"]
OLD_SKILL_DIRS = ["super-refine", "cleanup-wt", "arch-loop"]
BIN = ["factory-project-verifier.py", "factory-skills-ready.py", "factory-skills-ready-codex.py", "factory-lane.sh", "factory-calibration.py", "factory-verification-ready.py", "factory-github-read.py", "factory-collect-state.py", "factory-gh-guard.sh", "factory-host.sh", "factory-card.sh", "factory-status.py", "factory-status-render.py", "factory-wave-plan.sh",
       "factory-deps.sh", "factory-preflight.sh", "factory-merge-gate.sh",
       "factory-merge-policy.py", "factory-approval.py", "factory-env-check.sh", "factory-agents-md.py",
       "factory-settings.py", "factory-setup.py", "factory-setup-common.py", "factory-setup-board.py",
       "factory-usage.sh", "factory-pr-body.sh",
       "factory-review-file-refactor.sh", "factory-qa-file-bug.sh", "factory-stop.sh"]
WORKFLOWS = ["factory-wave.js", "ui-refine-loop.js", "bug-finder.js", "test-generator.js", "impact-analyzer.js"]
# Named, never '*': the whole pack would overwrite a repo's own skill of the same name (code-review).
HELPER_SKILLS = ["tdd", "diagnosing-bugs", "implement", "codebase-design", "code-review", "domain-modeling", "ask-matt"]


def helpers_cmd(readiness=None):
    """npx command for the helper skills a readiness result reports missing; None when none are.
    Without a result (Node not installed yet) it names all of them."""
    names = HELPER_SKILLS
    if readiness is not None:
        missing = {e["name"].split(":", 1)[1] for e in readiness.get("entries", [])
                   if e.get("status") == "missing" and e.get("name", "").startswith("mattpocock-skills:")}
        names = [s for s in HELPER_SKILLS if s in missing]
    if not names:
        return None
    return "npx -y skills@latest add mattpocock/skills " + " ".join("--skill " + s for s in names) + " -a claude-code -y"


HELPERS_CMD = helpers_cmd()
# Cloudflare's standalone whole-repo audit. Optional: installed by default, never
# required by a lane, so a missing copy is a note, not a red check.
SECURITY_AUDIT_CMD = "npx -y skills@latest add cloudflare/security-audit-skill --skill security-audit -a claude-code -y"

# System tools: why the board needs each, and the install command per OS family.
TOOLS = {
    "git": ("branches, worktrees and merges", {"mac": "brew install git", "apt": "sudo apt-get install -y git",
            "dnf": "sudo dnf install -y git", "win": "winget install --id Git.Git -e"}),
    "gh": ("reads and moves cards on GitHub", {"mac": "brew install gh", "apt": "sudo apt-get install -y gh",
           "dnf": "sudo dnf install -y gh", "win": "winget install --id GitHub.cli -e"}),
    "jq": ("the board scripts read JSON with it", {"mac": "brew install jq", "apt": "sudo apt-get install -y jq",
           "dnf": "sudo dnf install -y jq", "win": "winget install --id jqlang.jq -e"}),
    "node": ("the helper installer; actual skill files are checked separately",
             {"mac": "brew install node", "apt": "sudo apt-get install -y nodejs npm",
              "dnf": "sudo dnf install -y nodejs npm", "win": "winget install --id OpenJS.NodeJS.LTS -e"}),
}


# ── small helpers ──────────────────────────────────────────────────────────────

def out(obj, code=0):
    print(json.dumps(obj, indent=1))
    return code


def run(cmd, cwd=None, check=False, input=None):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, input=input)
    if check and r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd[:3])} failed: {(r.stderr or r.stdout).strip()[:300]}")
    return r


def have(tool):
    return shutil.which(tool) is not None


def os_family():
    sysname = platform.system()
    if sysname == "Darwin":
        return "mac"
    if sysname == "Windows" or os.environ.get("OS") == "Windows_NT" or re.match(r"(MINGW|MSYS|CYGWIN)", sysname):
        return "win"
    if have("apt-get"):
        return "apt"
    if have("dnf"):
        return "dnf"
    return "apt"


def read(path, default=""):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return default


def load_json(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def find_pack(explicit=None):
    """The pack checkout whose install.sh can (re)install pieces. None when not found."""
    cands = [explicit, os.environ.get("FACTORY_PACK"),
             os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
    home = os.path.expanduser("~/.claude/plugins")
    if os.path.isdir(home):
        cands += sorted(os.path.dirname(p) for p in glob.glob(os.path.join(home, "**", "install.sh"), recursive=True)
                        if ("factory-board" in p or "factory" in p) and "node_modules" not in p)
    for c in cands:
        if c and os.path.isfile(os.path.join(c, "install.sh")) and os.path.isdir(os.path.join(c, "skills", "factory-board")):
            return os.path.abspath(c)
    return None


def helper_readiness(root, host="claude", home=None, catalog=None):
    command = [sys.executable, os.path.join(os.path.dirname(__file__), "factory-skills-ready.py"),
               "--root", root, "--host", host, "--profile", "setup"]
    if home:
        command += ["--home", home]
    if catalog:
        command += ["--catalog", catalog]
    process = run(command)
    try:
        result = json.loads(process.stdout)
    except ValueError:
        result = {"ready": False, "entries": [], "error": process.stderr.strip()}
    return result


def security_audit_present(root, readiness):
    """Cloudflare's security-audit counts as installed when skills-lock.json lists it or the
    resolver found its SKILL.md (it is an optional QA entry in the registry)."""
    if "cloudflare/security-audit-skill" in read(os.path.join(root, "skills-lock.json")):
        return True
    return any(e.get("name") == "security-audit" and e.get("status") == "resolved"
               for e in (readiness or {}).get("entries", []))


def is_git_repo(root):
    return have("git") and run(["git", "rev-parse", "--is-inside-work-tree"], cwd=root).returncode == 0


def snippet_commands(pack):
    snip = load_json(os.path.join(pack, "hooks", "settings-snippet.json")) if pack else None
    if not snip:
        return []
    return [h["command"] for entries in snip["hooks"].values() for e in entries for h in e.get("hooks", [])]


def settings_commands(root):
    s = load_json(os.path.join(root, ".claude", "settings.json")) or {}
    return {h.get("command") for entries in (s.get("hooks") or {}).values() for e in entries
            for h in e.get("hooks", [])}


# ── config migration ───────────────────────────────────────────────────────────

def machine_tz():
    if os.environ.get("TZ"):
        return os.environ["TZ"]
    try:
        link = os.readlink("/etc/localtime")
        if "zoneinfo/" in link:
            return link.split("zoneinfo/", 1)[1]
    except OSError:
        pass
    return "UTC"


def migrate_config(cfg, host=None):
    """Return (new config, [human-readable change lines]). Pure; never drops a project setting
    that still means something. `host` (the actual worker host) fills a missing top-level
    `host` key; a set one is never replaced."""
    c = json.loads(json.dumps(cfg))
    changes = []
    variant = c.pop("variant", None)
    if variant is not None:
        changes.append(f"variant \"{variant}\" removed — labels route cards now"
                       + (" (cards get the qa label)" if variant == "qa-only" else ""))
        if variant == "qa-only":
            c["_qa_all"] = True  # read by board-migrate --qa-all, then dropped
    cols = c.get("columns")
    if cols != COLUMNS:
        extra = [x for x in (cols or []) if x not in COLUMNS and x != "Skipped"]
        c["columns"] = COLUMNS + extra
        if cols and "Skipped" in cols:
            changes.append("Skipped column removed from config")
        missing = [x for x in COLUMNS if x not in (cols or [])]
        if missing:
            changes.append("columns added: " + ", ".join(missing))
    tgt = c.get("target") or {}
    if tgt.get("type") == "url":
        c["target"] = {"type": "repo+url" if c.get("repo") else "repo", "url": tgt.get("url")}
        changes.append("URL-only target → repo board (a live site alone: /factory-qa <url>)")
    col = c.get("collect")
    if isinstance(col, dict) and any(k in col for k in ("errors", "feedback_paths", "lookback_runs")):
        errors = col.pop("errors", None)
        col.pop("feedback_paths", None)
        col.pop("lookback_runs", None)
        if "sources" not in col:
            col["sources"] = (["sentry"] if errors in ("auto", "sentry") else []) + ["github", "prs", "architecture"]
        changes.append("collect: intake/lookback keys → sources " + ", ".join(col["sources"]))
    ref = c.get("refine")
    if isinstance(ref, dict) and "qa_hook_rounds" in ref:
        ref.pop("qa_hook_rounds")
        changes.append("refine.qa_hook_rounds removed (the board no longer runs ui-refine-loop)")
    # A codex/opencode host leaves the default unset: it merges by hand (#47).
    if "merge_policy" not in c and (c.get("human_approves_merge") or (c.get("host") or host) in (None, "claude")):
        c["merge_policy"] = {"default": "human" if c.get("human_approves_merge") else "auto"}
        changes.append(f"merge rule: merge_policy.default \"{c['merge_policy']['default']}\" (from human_approves_merge)")
    if "migrations" not in c:
        c["migrations"] = {"allowed_envs": ["test", "staging"],
                           "target_env": "live" if c.get("base_branch", "main") in ("main", "master") else "staging"}
        changes.append("migrations: test + staging allowed (defaults)")
    n = c.get("notifications")
    if isinstance(n, dict) and n.get("channel") not in (None, "session"):
        changes.append(f"notifications: \"{n.get('channel')}\" → session (factory-board sends no messages)")
        n["channel"], n["chat_id"] = "session", None
    if not c.get("timezone"):
        c["timezone"] = machine_tz()
        changes.append(f"timezone {c['timezone']} added")
    if not c.get("worker_backend"):
        c["worker_backend"] = "workflow"
        changes.append("worker_backend \"workflow\" added")
    if host and "host" not in c:
        c["host"] = host
        changes.append(f"host \"{host}\" added")
    return c, changes
