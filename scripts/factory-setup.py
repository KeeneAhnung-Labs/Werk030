#!/usr/bin/env python3
"""factory-setup.py — the deterministic half of `/factory-board onboard`.

Onboard asks the questions; this script finds things out and fixes the must-haves,
so step 1 (Checks) can say "Fixed for you" without asking anything.

    factory-setup.py check   [--root DIR] [--pack DIR]            what is missing / old (read-only)
    factory-setup.py fix     [--root DIR] [--pack DIR] [--no-helpers] [--dry-run]
                                                                       apply every must-have, then re-check
    factory-setup.py migrate-config <config.json> [--dry-run]     old config keys → v3 keys
    factory-setup.py names   [--root DIR]                          two board-name suggestions
    factory-setup.py branch  [--root DIR]                          branches, deploy source, recommendation
    factory-setup.py board-rank    --owner O                       the user's boards, best column match first
    factory-setup.py board-migrate (--config C | --owner O --number N --repo R) [--qa-all] [--prune-empty] [--root DIR] [--dry-run]
                                                                       columns + labels + Skipped → Done

Every command prints one JSON object. `--text` on check/fix prints the short ✓ lists the
onboard screen shows instead.

What `fix` does, with NO question (all of it backed up first to
.claude/factory-board/backup/<ts>/):
  - installs or refreshes skills, .claude/bin scripts, workflows, guard hooks and their
    settings.json entries (runs the pack's install.sh) when any is missing or older
  - removes the folders of skills that no longer exist: super-refine, cleanup-wt, arch-loop
  - migrates every .claude/factory-board/configs/*.json to the v3 keys (migrate-config), and
    writes a missing top-level `host` from --host (check flags a host outside claude/codex/opencode)
  - `git init` when the folder is not a repo
  - adds Matt Pocock's helper skills with npx when Node is present and they are missing
It never installs a system tool or signs in: those come back in `needs` with the exact
command for this OS, for onboard to ask about.

`board-migrate` is the board half (needs `gh` with project scope): adds the missing
Status options (--prune-empty also drops unused extras such as a new board's Todo),
creates the three labels, maps old type labels, labels every card `qa`
on a board that was "qa-only" (--qa-all), moves Skipped cards to Done, removes the Skipped
option, and puts back any card status the option rewrite cleared. Before any write it saves
all cards and conversion intent in .claude/factory-board/migrations/ (under --root, the config project root, or cwd).
Re-run the same command from the same root to recover an interrupted upgrade. Keep the
board idle during migration: GitHub has no atomic compare-and-swap for field rewrites.
Before the first option rewrite it also saves the original card statuses to
.claude/factory-board/backup/board-<number>-<ts>.json for manual recovery.
No card is deleted. Detected concurrent edits are preserved or halt recovery.

Exit: 0 ok · 1 check found red items · 2 a gh call failed · 64 usage · 66 pack not found.
Stdlib only.
"""
from __future__ import annotations

import datetime as dt
import glob
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys


def _part(name, filename):
    """Load a sibling factory-setup-*.py part by path (hyphenated names cannot be imported)."""
    spec = importlib.util.spec_from_file_location(name, os.path.join(os.path.dirname(os.path.abspath(__file__)), filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Split to keep each file under 500 lines; re-exported so this module keeps its old names.
sys.dont_write_bytecode = True  # no __pycache__ beside the installed copies
_common = _part("factory_setup_common", "factory-setup-common.py")
board = _part("factory_setup_board", "factory-setup-board.py")
(COLUMNS, HOSTS, LABELS, OLD_LABELS, SKILLS, OLD_SKILL_DIRS, BIN, WORKFLOWS, HELPERS_CMD,
 SECURITY_AUDIT_CMD, TOOLS) = (
    _common.COLUMNS, _common.HOSTS, _common.LABELS, _common.OLD_LABELS, _common.SKILLS,
    _common.OLD_SKILL_DIRS, _common.BIN, _common.WORKFLOWS, _common.HELPERS_CMD,
    _common.SECURITY_AUDIT_CMD, _common.TOOLS)
(out, run, have, os_family, read, load_json, write_json, find_pack, helper_readiness,
 security_audit_present, is_git_repo, snippet_commands, settings_commands, machine_tz, migrate_config) = (
    _common.out, _common.run, _common.have, _common.os_family, _common.read, _common.load_json,
    _common.write_json, _common.find_pack, _common.helper_readiness, _common.security_audit_present,
    _common.is_git_repo, _common.snippet_commands, _common.settings_commands, _common.machine_tz,
    _common.migrate_config)
board_rank, board_migrate = board.board_rank, board.board_migrate


# ── check / fix ────────────────────────────────────────────────────────────────

def installed_version(root):
    return read(os.path.join(root, ".claude", "skills", "factory-board", "VERSION")) or None


def check(root, pack, host="claude", home=None, catalog=None):
    claude = os.path.join(root, ".claude")
    pack_version = read(os.path.join(pack, "VERSION")) if pack else None
    have_v = installed_version(root)
    upgrade_rec = load_json(os.path.join(claude, "factory-board", "upgrade.json")) or {}
    missing = []
    missing += [f"skill {s}" for s in SKILLS if not os.path.isfile(os.path.join(claude, "skills", s, "SKILL.md"))]
    missing += [f"script {b}" for b in BIN if not os.path.isfile(os.path.join(claude, "bin", b))]
    missing += [f"workflow {w}" for w in WORKFLOWS if not os.path.isfile(os.path.join(claude, "workflows", w))]
    hook_files = sorted(os.path.basename(p) for p in glob.glob(os.path.join(pack, "hooks", "*.py"))) if pack else []
    missing += [f"hook {h}" for h in hook_files if not os.path.isfile(os.path.join(claude, "hooks", h))]
    wired = settings_commands(root)
    unwired = [c for c in snippet_commands(pack) if c not in wired]
    if unwired:
        missing.append(f"settings.json: {len(unwired)} guard entr{'y' if len(unwired) == 1 else 'ies'}")
    old_dirs = [d for d in OLD_SKILL_DIRS if os.path.isdir(os.path.join(claude, "skills", d))]
    configs = {}
    verification = {}
    host_errors = {}
    for p in sorted(glob.glob(os.path.join(claude, "factory-board", "configs", "*.json"))):
        cfg = load_json(p)
        ready = subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__),
                                "factory-verification-ready.py"), "--config", p],
                               capture_output=True, text=True)
        if ready.returncode:
            verification[os.path.relpath(p, root)] = ready.stderr.strip()
        if isinstance(cfg, dict):
            if "host" in cfg and cfg["host"] not in HOSTS:
                host_errors[os.path.relpath(p, root)] = (
                    f"host \"{cfg['host']}\" must be one of {', '.join(HOSTS)}")
            _, ch = migrate_config(cfg, host)
            if ch:
                configs[os.path.relpath(p, root)] = ch
    older = bool(upgrade_rec.get("from")) or bool(old_dirs) or any(
        "variant" in " ".join(ch) or "Skipped" in " ".join(ch) or "collect:" in " ".join(ch) for ch in configs.values())
    # Any version other than the pack's needs the upgrade steps (same rule as install.sh): the
    # Werk030 rename reset 3.3.0 to 0.1.0, so "lower" no longer means "older".
    stale = bool(have_v and pack_version and have_v != pack_version)
    if stale:
        older = True
    from_v = upgrade_rec.get("from") or (have_v if stale else None)
    fam = os_family()
    needs = []
    for t in ("git", "gh", "jq", "node"):
        if not have(t if t != "node" else "npx"):
            why, cmds = TOOLS[t]
            cmd = cmds[fam]
            if t == "node":
                cmd += " && " + HELPERS_CMD + " && " + SECURITY_AUDIT_CMD
            needs.append({"kind": "tool", "name": t, "why": why, "command": cmd})
    readiness = helper_readiness(root, host, home, catalog)
    helpers = readiness["ready"]
    security_audit = security_audit_present(root, readiness)
    git = is_git_repo(root)
    ok = []
    if not missing:
        ok.append("factory-board skills, scripts and board engine present")
        if hook_files:
            # hooks/_*.py are helper modules a hook loads, not guards of their own.
            ok.append(f"{len([h for h in hook_files if not h.startswith('_')])} safety guards on")
    if git:
        ok.append("git repo found")
    if helpers:
        ok.append("required worker skills resolved for " + host)
    if security_audit:
        ok.append("security-audit skill installed (optional, run on demand)")
    red = bool(missing or old_dirs or configs or verification or host_errors or not git or needs or not helpers)
    return {
        "root": root, "pack": pack, "pack_version": pack_version, "installed_version": have_v,
        "upgrade": older, "from": from_v or ("older" if older else None),
        "added_skills": upgrade_rec.get("added_skills", []),
        "missing": missing, "old_dirs": old_dirs, "configs": configs, "verification": verification,
        "host_errors": host_errors, "git": git,
        "helper_skills": helpers, "security_audit": security_audit, "helper_readiness": readiness, "needs": needs, "os": fam, "ok": ok, "green": not red,
    }


def backup(root, paths, stamp):
    base = os.path.join(root, ".claude", "factory-board", "backup", stamp)
    dest, n = base, 1
    while os.path.exists(dest):  # a second fix in the same second gets its own folder
        n += 1
        dest = f"{base}-{n}"
    os.makedirs(dest)
    for p in paths:
        if not os.path.exists(p):
            continue
        rel = os.path.relpath(p, root)
        target = os.path.join(dest, rel)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        (shutil.copytree if os.path.isdir(p) else shutil.copy2)(p, target)
    return os.path.relpath(dest, root) + "/"


def fix(root, pack, helpers=True, dry=False, host="claude", home=None, catalog=None):
    before = check(root, pack, host, home, catalog)
    fixed, notes = [], []
    claude = os.path.join(root, ".claude")
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    to_backup = [os.path.join(claude, "settings.json"), os.path.join(claude, "factory-board", "configs")]
    to_backup += [os.path.join(claude, "skills", d) for d in before["old_dirs"]]
    bdir = None
    if not dry and (before["missing"] or before["old_dirs"] or before["configs"] or before["upgrade"]):
        bdir = backup(root, to_backup, stamp)

    if before["missing"]:
        if not pack:
            return {**before, "fixed": [], "error": "pack-not-found"}
        if not dry:
            # fix runs its own helper step below, after it re-resolves what the host sees
            r = run(["bash", os.path.join(pack, "install.sh"), "--no-helpers", root],
                    input="", cwd=root)
            if r.returncode != 0:
                return {**before, "fixed": fixed, "error": "install.sh failed: " + (r.stderr or r.stdout)[-300:]}
            rec = load_json(os.path.join(claude, "factory-board", "upgrade.json")) or {}
            before["added_skills"] = rec.get("added_skills", before["added_skills"])
        if before["upgrade"]:
            fixed.append("scripts, board engine and safety guards updated")
        else:
            fixed.append("factory-board skills, scripts and board engine installed")
            if any(m.startswith("hook") or m.startswith("settings") for m in before["missing"]):
                n = len(glob.glob(os.path.join(pack, "hooks", "[!_]*.py")))
                fixed.append(f"{n} safety guards switched on")
                fixed.append("settings.json entries added (backup kept)")
    elif before["upgrade"]:
        fixed.append("scripts, board engine and safety guards updated")
    if before["upgrade"]:
        added = before["added_skills"]
        fixed.insert(0, "skills updated" + (f"; added {', '.join(added)}" if added else ""))

    if before["old_dirs"]:
        if not dry:
            for d in before["old_dirs"]:
                shutil.rmtree(os.path.join(claude, "skills", d), ignore_errors=True)
        fixed.append("removed old folders: " + ", ".join(before["old_dirs"]))

    for rel, ch in before["configs"].items():
        p = os.path.join(root, rel)
        new, _ = migrate_config(load_json(p), host)
        if not dry:
            write_json(p, new)
        if before["upgrade"]:
            fixed.append(f"config moved to the new keys ({len(ch)} change{'s' if len(ch) != 1 else ''})")
        else:
            fixed.append(f"config repaired: {rel}")
        notes += ch

    if not before["git"] and have("git"):
        if not dry:
            run(["git", "init", "-q"], cwd=root)
        fixed.append("git repo created (git init)")

    if helpers and not before["helper_skills"] and have("npx"):
        cmd = _common.helpers_cmd(before["helper_readiness"])
        if cmd is None:
            notes.append("missing worker skills are not mattpocock/skills helpers; install them by hand: " +
                         ", ".join(e["name"] for e in before["helper_readiness"].get("entries", [])
                                   if e.get("status") == "missing"))
        elif not dry:
            r = run(["bash", "-c", cmd], cwd=root, input="")
            confirmed = helper_readiness(root, host, home, catalog)
            if confirmed["ready"]:
                fixed.append("worker skills re-resolved after helper installation")
            else:
                notes.append("helper install attempted; required skills remain unavailable: " +
                             ", ".join(e["name"] for e in confirmed.get("entries", []) if e["status"] == "missing"))
        else:
            notes.append("would attempt helper installation, then re-resolve actual host-visible files")

    if helpers and not before["security_audit"] and have("npx"):
        if not dry:
            run(["bash", "-c", SECURITY_AUDIT_CMD], cwd=root, input="")
            if security_audit_present(root, helper_readiness(root, host, home, catalog)):
                fixed.append("security-audit skill installed (Cloudflare, optional)")
            else:
                notes.append("security-audit install attempted and not found; optional, retry: " + SECURITY_AUDIT_CMD)
        else:
            notes.append("would install the optional security-audit skill")

    if not dry:
        up = os.path.join(claude, "factory-board", "upgrade.json")
        if os.path.exists(up):
            os.remove(up)
    after = check(root, pack, host, home, catalog) if not dry else before
    return {**after, "upgraded": before["upgrade"], "from": before["from"], "fixed": fixed,
            "notes": notes, "backup": bdir}


def text_report(res):
    lines = []
    if res.get("upgraded"):
        lines.append(f"Upgraded for you (backup: {res.get('backup') or '—'})")
    else:
        lines.append("Fixed for you:" if res.get("fixed") else "Checks:")
    done = res.get("fixed", []) + [o for o in res.get("ok", []) if not res.get("upgraded")
                                    and not any(o.split()[0] in f for f in res.get("fixed", []))]
    for f in done:
        lines.append(f"  ✓ {f}")
    if res.get("green"):
        lines.append("  ✓ re-checked: all green")
    elif "fixed" not in res:
        red = res.get("missing", [])[:3] + [f"old folder {d}" for d in res.get("old_dirs", [])] + \
            [f"config {c} uses old keys" for c in res.get("configs", {})] + ([] if res.get("git") else ["not a git repo"])
        lines += [f"  ✗ {r}" for r in red]
        if red:
            lines.append("  → fix: factory-setup.py fix")
    for entry in res.get("helper_readiness", {}).get("entries", []):
        if entry["status"] == "missing":
            lines.append(f"  ✗ missing {entry['name']} for {res['helper_readiness']['host']}; install it in that host and restart")
    if res.get("helper_readiness", {}).get("error"):
        lines.append("  ✗ " + res["helper_readiness"]["error"])
    for path, error in {**res.get("verification", {}), **res.get("host_errors", {})}.items():
        lines.append(f"  ✗ {path}: {error}")
    for n in res.get("needs", []):
        lines.append(f"  Needs your machine: {n['name']} isn't installed. It's needed for {n['why']}.")
        lines.append(f"    {n['command']}")
    return "\n".join(lines)


# ── board names and branches ──────────────────────────────────────────────────

def names(root):
    pkg = load_json(os.path.join(root, "package.json")) or {}
    base = (pkg.get("name") or "").split("/")[-1]
    if not base:
        m = re.search(r'^name\s*=\s*"([^"]+)"', read(os.path.join(root, "pyproject.toml")), re.M)
        base = m.group(1) if m else ""
    readme_title = ""
    for f in ("README.md", "readme.md", "README"):
        m = re.search(r"^#\s+(.+)$", read(os.path.join(root, f)), re.M)
        if m:
            readme_title = re.split(r"\s+[—–-]\s+|:\s", m.group(1).strip())[0].strip()
            break
    folder = os.path.basename(os.path.abspath(root))
    cap = lambda s: s[:1].upper() + s[1:]
    first = cap(base or readme_title or folder)
    second = cap(readme_title or base or folder)
    empty = not base and not readme_title and not os.listdir(root) if os.path.isdir(root) else True
    if empty:
        return {"names": [f"{folder} board", "My first board"], "from": "folder"}
    n1, n2 = f"{first} board", f"{second} build board"
    return {"names": [n1, n2], "from": "package.json" if base else ("README" if readme_title else "folder")}


def branch(root):
    git = lambda *a: run(["git", *a], cwd=root)
    if not is_git_repo(root):
        return {"git": False, "branches": [], "staging": False, "deploy": None,
                "recommend": "main", "create_staging": False}
    local = [b for b in git("branch", "--format=%(refname:short)").stdout.split() if b]
    remote = [b.split("/", 1)[1] for b in git("branch", "-r", "--format=%(refname:short)").stdout.split()
              if "/" in b and not b.endswith("/HEAD")]
    allb = sorted(set(local + remote))
    head = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").stdout.strip().split("/", 1)[-1]
    default = head or ("main" if "main" in allb else ("master" if "master" in allb else (local[0] if local else "main")))
    staging = next((b for b in ("staging", "develop", "dev") if b in allb), None)
    deploy = None
    if os.path.exists(os.path.join(root, "vercel.json")) or os.path.isdir(os.path.join(root, ".vercel")):
        deploy = f"Vercel deploys {default}"
    elif os.path.exists(os.path.join(root, "netlify.toml")):
        deploy = f"Netlify deploys {default}"
    else:
        for wf in glob.glob(os.path.join(root, ".github", "workflows", "*.y*ml")):
            body = read(wf)
            if re.search(r"deploy|vercel|netlify|fly|render|heroku|pages", body, re.I) and re.search(
                    rf"branches:\s*\[?\s*['\"]?{re.escape(default)}\b", body):
                deploy = f"{os.path.basename(wf)} deploys {default}"
                break
    return {"git": True, "branches": [b for b in allb if not b.startswith(("issue-", "feat/", "fix/"))][:8],
            "default": default, "staging": staging, "deploy": deploy,
            "recommend": staging or "staging", "create_staging": staging is None,
            "create_command": None if staging else f"git push origin {default}:staging"}


# ── CLI ────────────────────────────────────────────────────────────────────────

def flag(argv, name, default=None):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return default


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0 if argv else 64
    cmd, rest = argv[0], argv[1:]
    root = os.path.abspath(flag(rest, "--root", os.getcwd()))
    dry = "--dry-run" in rest
    try:
        if cmd in ("check", "fix"):
            pack = find_pack(flag(rest, "--pack"))
            host, home, catalog = flag(rest, "--host", "claude"), flag(rest, "--home", os.environ.get("FACTORY_SKILLS_HOME")), flag(rest, "--catalog", os.environ.get("FACTORY_SKILLS_CATALOG"))
            if host not in ("claude", "codex"):
                raise ValueError("--host must be claude or codex")
            res = check(root, pack, host, home, catalog) if cmd == "check" else fix(root, pack, "--no-helpers" not in rest, dry, host, home, catalog)
            if res.get("error") == "pack-not-found":
                print(json.dumps(res, indent=1))
                return 66
            if "--text" in rest:
                print(text_report(res))
                return 0 if res["green"] else 1
            return out(res, 0 if res["green"] else 1)
        if cmd == "migrate-config":
            path = rest[0] if rest and not rest[0].startswith("-") else None
            if not path:
                return 64
            new, changes = migrate_config(load_json(path) or {})
            if not dry and changes:
                write_json(path, new)
            return out({"config": path, "changes": changes, "written": bool(changes and not dry)})
        if cmd == "names":
            return out(names(root))
        if cmd == "branch":
            return out(branch(root))
        if cmd == "board-rank":
            owner = flag(rest, "--owner")
            if not owner:
                return 64
            return out(board_rank(owner))
        if cmd == "board-migrate":
            # --config fills owner / number / repo and the qa-all flag an upgraded
            # "qa-only" config left behind (`_qa_all`, removed once applied).
            cfg_path = flag(rest, "--config")
            if cfg_path and "--root" not in rest:
                config_dir = os.path.dirname(os.path.abspath(cfg_path))
                suffix = os.path.join('.claude', 'factory-board', 'configs')
                root = config_dir[:-len(suffix)].rstrip(os.sep) if config_dir.endswith(os.sep + suffix) else config_dir
            cfg = load_json(cfg_path) if cfg_path else {}
            cfg = cfg if isinstance(cfg, dict) else {}
            proj = cfg.get("project") or {}
            m = re.search(r"github\.com[:/]([^/]+/[^/.]+)", ((cfg.get("repo") or {}).get("remote") or ""))
            owner = flag(rest, "--owner") or proj.get("owner")
            number = flag(rest, "--number") or proj.get("number")
            repo = flag(rest, "--repo") or (m.group(1) if m else None)
            if not (owner and number and repo):
                return 64
            qa_all = "--qa-all" in rest or bool(cfg.get("_qa_all"))
            res = board_migrate(owner, int(number), repo, qa_all, dry, "--prune-empty" in rest, root, cfg_path)
            return out(res)
    except (RuntimeError, OSError, ValueError, KeyError, TypeError) as e:
        return out({"error": str(e)}, 2)
    print(__doc__, file=sys.stderr)
    return 64


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
