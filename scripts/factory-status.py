#!/usr/bin/env python3
"""factory-status.py — read-only live snapshot of the factory-board pipeline.

Renders the richer status template defined in
`.claude/skills/factory-board/references/status.md` (fixed 80-col Kanban
plus dedicated Workers / Block-reasons / Recent / Health sections).

The same template can be hand-rendered by the model — but the token-by-
token box-drawing takes ≈3 min per invocation, which makes the richer
view impractical in practice. This script renders it in ≈1.3 s by doing
the layout as a single Python pass.

What it does:
  1. Resolve config slug: arg | `.claude/factory-board/active` | sole config.
  2. ONE GraphQL call for project items (number, title, labels, Status).
  3. ONE `gh issue view` per Blocked card for reason-tag extraction.
  4. Read today's manifest and pipe everything to the locked-template
     renderer that prints the 80-col snapshot matching the spec in
     references/status.md.

What it does NOT do:
  - Any GitHub mutations (read-only verb — same forbidden set as the skill).
  - Touch the manifest, locks, or worktrees.
  - Wait for or poll workers.

Cross-platform: pure Python 3 stdlib + `gh` CLI. Works on macOS, Linux,
Windows (PowerShell / CMD / Git Bash / WSL). No bash, no jq.

Usage:
  python .claude/bin/factory-status.py [<config-slug>]

Exit codes:
  0  ok
  64 missing arg + no active marker + no single config
  66 config not found
  67 gh / network failure
"""

from __future__ import annotations

import datetime
import importlib.util
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable

# Make box-drawing chars render on Windows consoles too.
try:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
except Exception:
    pass


# The pure parser and renderer live next to this file (kept under 500 lines);
# load by path because the name has hyphens. No __pycache__ beside installed copies.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "factory_status_render", Path(__file__).with_name("factory-status-render.py"))
_render = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_render)
LANE_ORDER, LANE_GLYPH, LANE_ROLE, BOARD_ORDER = (
    _render.LANE_ORDER, _render.LANE_GLYPH, _render.LANE_ROLE, _render.BOARD_ORDER)
sanitize_title, hms_to_epoch, parse_manifest, visual_width = (
    _render.sanitize_title, _render.hms_to_epoch, _render.parse_manifest, _render.visual_width)
attempt_str, reason_for, field_status, render_kanban = (
    _render.attempt_str, _render.reason_for, _render.field_status, _render.render_kanban)


# ───────────────────────────── side-effecting helpers ─────────────────────────────

# Slugs are file-system identifiers (configs/<slug>.json, runs/<date>-<slug>.md),
# so we constrain them to a safe character class up front. Without this, a
# slug like `../../../../etc/passwd` would slide through `Path(f"...{slug}...")`
# and let an arg read arbitrary `.json` files relative to CWD. The script is
# read-only so the blast radius is limited, but the read-only contract in
# `status.md` reads stronger than what the unguarded code delivers — close
# the gap here.
_SLUG_RE = re.compile(r"\A[A-Za-z0-9._-]+\Z")


def valid_slug(slug: str) -> bool:
    # `.` and `..` are pure-dot literals that pass the regex's char class but
    # are path-traversal sentinels — reject them explicitly. (`Path(.json)`
    # would land at `.claude/factory-board/configs/.json` which still wouldn't
    # escape the configs dir, but the manifest path uses the same slug too
    # and `..` there does escape.)
    if slug in (".", ".."):
        return False
    return bool(_SLUG_RE.match(slug))


def resolve_config_slug(argv: list[str]) -> str:
    if len(argv) > 1 and argv[1]:
        return argv[1]
    active = Path(".claude/factory-board/active")
    if active.is_file():
        return active.read_text().strip()
    cfgs = sorted(Path(".claude/factory-board/configs").glob("*.json"))
    if len(cfgs) == 1:
        return cfgs[0].stem
    print(f"usage: {argv[0]} <config-slug>  (or set .claude/factory-board/active)", file=sys.stderr)
    sys.exit(64)


def gh(*args: str, check: bool = True) -> str:
    """Run gh and return stdout. Exits 67 on failure when check=True."""
    try:
        proc = subprocess.run(
            ["gh", *args], capture_output=True, text=True, encoding="utf-8", check=False
        )
    except FileNotFoundError:
        print("gh CLI not found on PATH", file=sys.stderr)
        sys.exit(67)
    if proc.returncode != 0:
        if check:
            print(f"gh call failed ({' '.join(args[:3])}…)", file=sys.stderr)
            if proc.stderr.strip():
                print(proc.stderr.strip(), file=sys.stderr)
            sys.exit(67)
        return ""
    return proc.stdout


# ───────────────────────────── GraphQL ─────────────────────────────
# Targeted query — number, title, labels, Status only. ~3 KB vs. 100+ KB for
# `gh project item-list --format json` (which slurps every issue body).
# `repositoryOwner(login:)` is the abstract owner; `... on ProjectV2Owner`
# picks the `projectV2` field which both User and Organization implement.
# `$after` is nullable — first page omits the `-F after=…` arg entirely
# (default null) so we don't have to pass a sentinel value.

ITEMS_QUERY = """
query($owner:String!, $number:Int!, $after:String) {
  repositoryOwner(login:$owner) {
    ... on ProjectV2Owner {
      projectV2(number:$number) {
        items(first:100, after:$after) {
          pageInfo { endCursor hasNextPage }
          nodes {
            content { ... on Issue { number title labels(first:20){nodes{name}} } }
            fieldValues(first:8) {
              nodes { ... on ProjectV2ItemFieldSingleSelectValue {
                name field { ... on ProjectV2SingleSelectField { name } } } }
            }
          }
        }
      }
    }
  }
}
"""

# Hard ceiling on pagination depth. 20 pages × 100 items = 2000 cards, which
# is well past any realistic factory-board project (the dispatcher's 5000-pt/hr
# GraphQL budget makes a 20-page snapshot a meaningful chunk of quota). If a
# project ever exceeds this, we print a truncation warning rather than loop
# forever on a buggy server response.
MAX_ITEM_PAGES = 20


def paginate_items(
    fetch: Callable[[str | None], dict[str, Any]],
    max_pages: int = MAX_ITEM_PAGES,
) -> tuple[list[dict[str, Any]], bool]:
    """Walk `fetch(after) → graphql_payload` until pagination is exhausted.

    Pure: no I/O of its own — the `fetch` callable does all I/O. Returns
    (all_nodes, hit_cap), where `hit_cap` is True iff we stopped because
    of `max_pages` (i.e., the project is bigger than we surfaced).
    """
    all_nodes: list[dict[str, Any]] = []
    after: str | None = None
    for _ in range(max_pages):
        payload = fetch(after)
        items_section = (
            ((payload.get("data") or {})
                .get("repositoryOwner") or {})
                .get("projectV2") or {}
        ).get("items") or {}
        all_nodes.extend(items_section.get("nodes") or [])
        page_info = items_section.get("pageInfo") or {}
        if not page_info.get("hasNextPage"):
            return all_nodes, False
        after = page_info.get("endCursor")
        if not after:
            return all_nodes, False
    return all_nodes, True


# ───────────────────────────── main ─────────────────────────────


def main() -> int:
    config_slug = resolve_config_slug(sys.argv)
    if not valid_slug(config_slug):
        print(
            f"invalid config slug: {config_slug!r} "
            f"(allowed chars: letters, digits, '.', '_', '-')",
            file=sys.stderr,
        )
        return 64
    config_path = Path(f".claude/factory-board/configs/{config_slug}.json")
    if not config_path.is_file():
        print(f"config not found: {config_path}", file=sys.stderr)
        return 66

    cfg = json.loads(config_path.read_text())
    project_owner: str = cfg["project"]["owner"]
    project_number: int = int(cfg["project"]["number"])
    runs_dir = cfg.get("paths", {}).get("runs_dir", "docs/factory-board/runs")
    run_date = datetime.date.today().isoformat()
    manifest_path = Path(runs_dir) / f"{run_date}-{config_slug}.md"

    # ── fetch project items (paginated) ──
    def fetch_page(after: str | None) -> dict[str, Any]:
        args = [
            "api", "graphql",
            "-f", f"query={ITEMS_QUERY}",
            "-F", f"owner={project_owner}",
            "-F", f"number={project_number}",
        ]
        if after:
            # First page leaves `$after` unset → GraphQL defaults to null.
            args += ["-F", f"after={after}"]
        out = gh(*args)
        payload: dict[str, Any] = json.loads(out)
        if payload.get("errors"):
            print("graphql returned errors:", file=sys.stderr)
            for err in payload["errors"]:
                print(f"  - {err.get('message')}", file=sys.stderr)
            sys.exit(67)
        return payload

    items_raw, hit_cap = paginate_items(fetch_page)
    if hit_cap:
        print(
            f"warning: stopped after {MAX_ITEM_PAGES * 100} items — "
            f"kanban may not show every card",
            file=sys.stderr,
        )

    items: list[dict[str, Any]] = []
    for n in items_raw:
        c = n.get("content") or {}
        if not c.get("number"):
            continue
        items.append({
            "number": c["number"],
            "title": sanitize_title(c.get("title") or ""),
            "labels": [
                l["name"]
                for l in (c.get("labels", {}).get("nodes") or [])
                if l.get("name")
            ],
            "status": field_status(n),
        })

    by_status: dict[str, list[dict[str, Any]]] = {
        s: sorted([i for i in items if i["status"] == s], key=lambda x: -x["number"])
        for s in BOARD_ORDER
    }

    # ── fetch reason-tag comments for Blocked only ──
    # Skip silently on error so a stale token doesn't break the rest of the
    # snapshot. The body is capped at 4000 chars; emojis in the locked
    # vocabulary land at the top of any well-formed reason-tag comment.
    reasons: dict[int, str] = {}
    for it in by_status["Blocked"]:
        n = it["number"]
        out = gh("issue", "view", str(n), "--json", "comments", check=False)
        if not out:
            continue
        try:
            comments = json.loads(out).get("comments") or []
        except json.JSONDecodeError:
            continue
        comments.sort(key=lambda c: c.get("createdAt", ""))
        body = (comments[-1].get("body") if comments else "") or ""
        reasons[n] = body[:4000]

    # ── parse manifest ──
    manifest_text = manifest_path.read_text() if manifest_path.is_file() else ""
    now_epoch = int(time.time())
    state = parse_manifest(manifest_text, run_date)
    inflight = state["inflight"]
    recents = state["recents"][-5:][::-1]  # last 5, newest first
    last_tick = state["last_tick"]
    start_hms = state["start_hms"]
    exited = state["exited"]
    reaped_count = state["reaped_count"]

    # ── tiny closures over items / inflight / now_epoch ──
    def item_by_number(n: int) -> dict[str, Any] | None:
        return next((i for i in items if i["number"] == n), None)

    def glyph_for_issue(n: int) -> str:
        for lane, v in inflight.items():
            if v["issue"] == str(n):
                return LANE_GLYPH[lane]
        return "  "

    def worker_dur(hms: str) -> str:
        d = now_epoch - hms_to_epoch(run_date, hms)
        if d < 3600:
            return f"{d // 60}m"
        if d < 86400:
            return f"{d // 3600}h"
        return f"{d // 86400}d"

    def delta_ago(hms: str | None) -> str:
        if not hms:
            return "?"
        d = now_epoch - hms_to_epoch(run_date, hms)
        if d < 90:
            return f"{d}s ago"
        if d < 5400:
            return f"{d // 60}m ago"
        if d < 86400:
            return f"{d // 3600}h {(d % 3600) // 60}m ago"
        return f"{d // 86400}d ago"

    def t_minus(ep: int) -> str:
        d = now_epoch - ep
        if d < 60:
            return "T-1m" if d >= 30 else "T-0m"
        if d < 3600:
            return f"T-{d // 60}m"
        if d < 86400:
            return f"T-{d // 3600}h"
        return f"T-{d // 86400}d"

    def reason_for_issue(n: int) -> tuple[str, str]:
        return reason_for(reasons.get(n, ""))

    # ── header ──
    proj = cfg["project"]
    mode_label = "human-approves" if cfg.get("human_approves_merge") else "auto-merge"
    tg = cfg.get("truth_gate", "off")
    tt = cfg.get("truth_threshold", 70)
    gate_label = {"off": "off", "always": "always"}.get(tg, f"non-trivial (≥{tt})")
    bot_login = (
        cfg.get("notifications", {}).get("bot_identity")
        or cfg.get("claim", {}).get("assignee_login")
        or "?"
    )
    max_workers = cfg.get("max_workers", 3)

    print(f"📊 factory-board · {proj['title']} (#{proj['number']})")
    print("─" * 80)
    print(f"config: {config_slug}   labels: qa · bug · feature   base: {cfg.get('base_branch', '?')}")
    print(f"mode:   {mode_label:<22} truth gate: {gate_label}")
    print()

    # ── kanban ──
    print(render_kanban(by_status, glyph_for_issue, lambda n: reason_for_issue(n)[0]))

    # ── workers ──
    print()
    active = len(inflight)
    run_active = bool(last_tick) and not exited

    if not run_active and active == 0:
        print(f"▎Workers  (claim: {bot_login})")
        print("   (no active run — `factory-board run` to start)")
    else:
        print(f"▎Workers  (claim: {bot_login} · {active}/{max_workers} active)")
        if active == 0:
            print("   (idle)")
        else:
            for lane in sorted(inflight, key=LANE_ORDER.index):
                v = inflight[lane]
                glyph = LANE_GLYPH[lane]
                role = LANE_ROLE[lane]
                item = item_by_number(int(v["issue"]))
                extras: list[str] = []
                if item:
                    extras = [
                        l for l in item["labels"]
                        if l.startswith("loop:") and not l.startswith("loop:in-")
                    ]
                extra = (" · " + ", ".join(extras)) if extras else ""
                print(
                    f"   {glyph} {role}  #{v['issue']}  attempt {attempt_str(item)} · "
                    f"{worker_dur(v['ts'])}{extra}"
                )

    # ── block reasons ──
    print()
    print("▎Block reasons")
    blockers = by_status["Blocked"]
    if not blockers:
        print("   (none)")
    else:
        groups: dict[str, dict[str, Any]] = {}
        for it in blockers:
            em, txt = reason_for_issue(it["number"])
            g = groups.setdefault(em, {"text": txt, "issues": []})
            g["issues"].append(f"#{it['number']}")
        for em, g in sorted(groups.items(), key=lambda kv: -len(kv[1]["issues"])):
            issues_str = ", ".join(g["issues"])
            print(f"   {em} ×{len(g['issues'])}  {g['text']:<18}  {issues_str}")

    # ── recent events ──
    print()
    print("▎Recent  (last 5 manifest events)")
    if not recents:
        print("   (no manifest events yet)")
    else:
        for r in recents:
            t = t_minus(r["epoch"])
            # Dispatch detail (`attempt N/3`) is filled in at render time
            # because the manifest doesn't encode the rebuild count at
            # dispatch time — the number shown reflects the issue's *current*
            # label. Live workers in the §Workers block above use the same
            # source, so the two stay consistent with each other.
            detail = r["detail"]
            if r["verb"] == "dispatch" and not detail:
                issue_num = int(r["issue"].lstrip("#"))
                detail = f"attempt {attempt_str(item_by_number(issue_num))}"
            if r["target"]:
                print(
                    f"   {t:<7} {r['glyph']} {r['verb']:<9} {r['issue']:<4} → "
                    f"{r['target']:<9} {detail}"
                )
            else:
                print(
                    f"   {t:<7} {r['glyph']} {r['verb']:<9} {r['issue']:<4}   "
                    f"        {detail}"
                )

    # ── health ──
    print()
    print("▎Health")
    if run_active:
        print(
            f"   last tick: {delta_ago(last_tick)}    run started: {delta_ago(start_hms)}"
            f"    workers: {active}/{max_workers}    worktrees cleaned: {reaped_count}"
        )
    elif exited and start_hms:
        print(
            f"   last run: completed {delta_ago(last_tick or start_hms)}    "
            f"workers: 0/{max_workers} idle"
        )
    else:
        print(f"   no run today    workers: 0/{max_workers} idle")

    return 0


if __name__ == "__main__":
    # shim: delegate to factory status when run directly (box 0.5)
    import os as _os, subprocess as _sp
    def _find_factory_cli():
        if _os.environ.get('FACTORY_CLI'): return _os.environ['FACTORY_CLI']
        _here = _os.path.dirname(_os.path.abspath(__file__))
        for _ in range(8):
            for _r in ['factory-cli/target/release/factory', 'factory']:
                _c = _os.path.join(_here, _r)
                if _os.path.isfile(_c) and _os.access(_c, _os.X_OK): return _c
            _here = _os.path.dirname(_here)
        import shutil as _sh; return _sh.which('factory') or 'factory'
    sys.exit(_sp.run([_find_factory_cli(), 'status'] + sys.argv[1:]).returncode)
