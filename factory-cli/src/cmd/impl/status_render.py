#!/usr/bin/env python3
"""factory-status-render.py — the pure half of factory-status.py.

Lane constants, the manifest grammar, and the 80-col kanban layout. No I/O,
so tests/test_status_parse.py can pin them with fixtures. factory-status.py
loads this file by path (its name has hyphens) and re-exports every name.
"""

from __future__ import annotations

import datetime
import re
import unicodedata
from typing import Any, Callable


# ───────────────────────────── lane constants ─────────────────────────────
# Used by dispatch parsing, kanban glyph lookup, and the workers section.
# Source of truth — never inline these as dict literals at call sites.

LANE_ORDER: tuple[str, ...] = ("build", "qa", "review")
LANE_GLYPH = {"build": "🔨", "qa": "🔍", "review": "✏️"}
LANE_LABEL = {"build": "Building", "qa": "QA", "review": "Review"}
LANE_ROLE = {"build": "Builder ", "qa": "Tester  ", "review": "Reviewer"}

# Board columns, left to right as they sit on the GitHub project. The kanban
# prints in exactly this order. Backlog and Done collapse to one line of numbers.
BOARD_ORDER: tuple[str, ...] = (
    "Backlog", "Ready", "Building", "QA", "Review", "Blocked", "Done",
)
COLLAPSED_TAIL = {"Backlog": "(not started, collapsed)", "Done": "(squash-merged, collapsed)"}


# ───────────────────────────── manifest grammar ─────────────────────────────
# The dispatcher's log format lives in `scripts/factory-run.sh`. These
# regexes are the contract between the two. When the dispatcher changes a
# log line, update the regex here AND add a fixture to `tests/` so the
# divergence can't sneak back in.

TS_RE = re.compile(r"^\[(\d{2}):(\d{2}):(\d{2})\] (.*)$")
# Dispatcher emits: `dispatch lane=${lane} issue=#${issue} pid=${pid} claim=...`
# Lanes are restricted to the known set so a typo'd lane never reaches the
# LANE_GLYPH / LANE_ORDER lookups below.
DISPATCH_RE = re.compile(r"dispatch lane=(build|qa|review) issue=#(\d+) pid=(\d+)")
# Two reap variants in the dispatcher:
#   `reaped stale lock + swept assignee on #N (pid=P)`
#   `reaped stale lock for #N (pid=P)`
# And `pid=${PID:-empty}` can expand to `pid=empty` when the PID was lost.
REAP_RE = re.compile(r"reaped stale lock\b[^#]*#(\d+) \(pid=(\d+|empty)\)")
ZOMBIE_RE = re.compile(r"zombie [a-z]+ worker on #(\d+) \(pid=(\d+)\)(.*)$")
ALERT_RE = re.compile(r"block-rate alert: (.+)$")


# ───────────────────────────── pure helpers ─────────────────────────────

# Control chars (C0 + DEL) sourced from GitHub-controlled issue titles would
# otherwise reach the terminal verbatim and could redraw the kanban frame
# (e.g. a title containing `\x1b[2K\r`). Strip them at ingestion. Tabs, LF,
# and CR are all in this range — none have a legitimate place in a one-line
# title display anyway.
_CTRL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")


def sanitize_title(s: str) -> str:
    return _CTRL_CHARS_RE.sub("", s)


def hms_to_epoch(today_iso: str, hms: str) -> int:
    """Combine an ISO date + HH:MM:SS local time into a Unix epoch.

    Pure: no module state, no I/O. `today_iso` is passed explicitly so the
    manifest parser can be unit-tested with a fixed date.
    """
    try:
        dt = datetime.datetime.strptime(f"{today_iso} {hms}", "%Y-%m-%d %H:%M:%S")
        return int(dt.timestamp())
    except ValueError:
        return 0


def parse_manifest(text: str, today_iso: str) -> dict[str, Any]:
    """Parse a factory-board run manifest into structured state.

    Pure function (no I/O, no global state) so it can be unit-tested with
    hand-crafted fixtures. Returns a dict with:
      inflight: {lane → {pid, issue, ts}}    — workers currently dispatched
      recents: [{epoch, verb, glyph, issue, target, detail}, ...]
      last_tick: HH:MM:SS of the most recent `tick —` line, or None
      start_hms: HH:MM:SS of the most recent `factory-board run started`, or None
      exited: True if the run has logged `exiting cleanly`
      reaped_count: number of `reaped stale lock ...` lines seen
    """
    inflight: dict[str, dict[str, str]] = {}
    recents: list[dict[str, Any]] = []
    last_tick: str | None = None
    start_hms: str | None = None
    exited = False
    reaped_count = 0

    for line in (text or "").splitlines():
        m = TS_RE.match(line)
        if not m:
            continue
        h, mi, s, rest = m.groups()
        hms = f"{h}:{mi}:{s}"
        ep = hms_to_epoch(today_iso, hms)

        if "factory-board run started" in rest:
            start_hms = hms
            exited = False
            continue
        if "exiting cleanly" in rest:
            exited = True
            continue
        if rest.startswith("tick "):
            last_tick = hms
            continue

        if dm := DISPATCH_RE.search(rest):
            lane, issue, pid = dm.groups()
            # Clean lane handoffs (Build → QA → Review) don't emit reap/zombie
            # lines, so the prior lane's inflight entry would otherwise linger
            # and render as a phantom concurrent worker. A fresh dispatch into
            # a later lane for the same issue is proof the earlier lane
            # finished — drop the prior entry before recording the new one.
            for prior in LANE_ORDER[: LANE_ORDER.index(lane)]:
                if inflight.get(prior, {}).get("issue") == issue:
                    del inflight[prior]
            inflight[lane] = {"pid": pid, "issue": issue, "ts": hms}
            recents.append({
                "epoch": ep, "verb": "dispatch", "glyph": LANE_GLYPH[lane],
                "issue": f"#{issue}", "target": LANE_LABEL[lane],
                # `attempt N/3` is filled in at render time from current
                # labels — the manifest doesn't encode it at dispatch time.
                "detail": "",
            })
            continue
        if rm := REAP_RE.search(rest):
            # The dispatcher logs `reaped stale lock ...` for every reap; bump
            # the housekeeping counter here (one branch, not two) and record
            # the event. `pid=empty` matches when the dispatcher couldn't
            # recover the PID from the lock file — in that case we can't drop
            # a specific inflight entry, but the reap is still worth surfacing.
            reaped_count += 1
            issue, pid = rm.groups()
            if pid != "empty":
                for lane, v in list(inflight.items()):
                    if v["pid"] == pid:
                        del inflight[lane]
            recents.append({
                "epoch": ep, "verb": "reap", "glyph": "♻",
                "issue": f"#{issue}", "target": "",
                "detail": "stale lock + assignee swept",
            })
            continue
        if zm := ZOMBIE_RE.search(rest):
            issue, pid, det = zm.groups()
            for lane, v in list(inflight.items()):
                if v["pid"] == pid:
                    del inflight[lane]
            recents.append({
                "epoch": ep, "verb": "zombie", "glyph": "💀",
                "issue": f"#{issue}", "target": "", "detail": det.strip(" —"),
            })
            continue
        if am := ALERT_RE.search(rest):
            recents.append({
                "epoch": ep, "verb": "alert", "glyph": "⚠",
                "issue": "", "target": "", "detail": am.group(1),
            })

    return {
        "inflight": inflight,
        "recents": recents,
        "last_tick": last_tick,
        "start_hms": start_hms,
        "exited": exited,
        "reaped_count": reaped_count,
    }


def visual_width(s: str) -> int:
    """Approximate east-asian-width-aware cell count."""
    w = 0
    for c in s:
        if unicodedata.category(c) == "Mn" or ord(c) == 0xFE0F:
            continue
        if unicodedata.east_asian_width(c) in ("W", "F"):
            w += 2
        elif ord(c) >= 0x2600:  # most symbol/emoji blocks render wide
            w += 2
        else:
            w += 1
    return w


def vpad(s: str, width: int) -> str:
    """Right-pad s with spaces to occupy `width` visual cells."""
    diff = width - visual_width(s)
    return s + (" " * diff) if diff > 0 else s


def truncate_to(s: str, width: int) -> str:
    """Truncate s to <= width visual cells, adding … if shortened."""
    if visual_width(s) <= width:
        return s
    out = ""
    for c in s:
        if visual_width(out + c) > width - 1:
            return out + "…"
        out += c
    return out


def box_top(label: str, count: int) -> str:
    head = f"┌─ {label:<8} [{count}] "
    fill = "─" * (80 - visual_width(head) - 1)
    return head + fill + "┐"


def box_bot() -> str:
    return "└" + ("─" * 78) + "┘"


def box_line(body: str) -> str:
    body = truncate_to(body, 76)
    return f"│ {vpad(body, 76)} │"


def rebuild_count(item: dict[str, Any] | None) -> int:
    """Read `loop:rebuild-N` from labels; 0 if absent."""
    if not item:
        return 0
    for lab in item["labels"]:
        if m := re.match(r"loop:rebuild-(\d+)", lab):
            return int(m.group(1))
    return 0


def attempt_str(item: dict[str, Any] | None) -> str:
    """`attempt N/3` derived from the issue's current `loop:rebuild-N` label."""
    return f"{min(rebuild_count(item) + 1, 3)}/3"


def rebuild_suffix(item: dict[str, Any]) -> str:
    k = rebuild_count(item)
    return f"↻ {min(k + 1, 3)}/3" if k else ""


REASON_TABLE: list[tuple[str, str]] = [
    ("🛡", "dependency gate"),
    ("🔐", "missing creds"),
    ("💳", "quota / billing"),
    ("❓", "ambiguous AC"),
    ("⚙",  "infra / tooling"),
]


def reason_for(body: str) -> tuple[str, str]:
    """Pick the leading reason emoji from a comment body; fall back to 🚫."""
    for em, txt in REASON_TABLE:
        if em in body:
            return em, txt
    return "🚫", "other"


def field_status(node: dict[str, Any]) -> str:
    """Read the `Status` single-select field from a project-item node."""
    for fv in (node.get("fieldValues", {}).get("nodes") or []):
        if fv and fv.get("field", {}).get("name") == "Status":
            return fv.get("name") or "Backlog"
    return "Backlog"


def render_collapsed(label: str, lane_items: list[dict[str, Any]]) -> str:
    """One line of issue numbers, newest first, `… +N more` past 76 cols."""
    out = [box_top(label, len(lane_items))]
    if not lane_items:
        out.append(box_line("(empty)"))
    else:
        nums = [f"#{x['number']}" for x in lane_items]
        tail = "   " + COLLAPSED_TAIL[label]
        accum: list[str] = []
        for i, x in enumerate(nums):
            remaining = len(nums) - i - 1
            candidate = " ".join(accum + [x])
            proposed = candidate + (f" … +{remaining} more" if remaining > 0 else "") + tail
            if visual_width(proposed) > 76:
                break
            accum.append(x)
        remaining = len(nums) - len(accum)
        out.append(box_line(" ".join(accum) + (f" … +{remaining} more" if remaining > 0 else "") + tail))
    out.append(box_bot())
    return "\n".join(out)


def render_kanban(
    by_status: dict[str, list[dict[str, Any]]],
    glyph_for: Callable[[int], str],
    reason_glyph_for: Callable[[int], str],
) -> str:
    """The kanban boxes in BOARD_ORDER. Pure: lookups come in as callables."""
    boxes: list[str] = []
    for label in BOARD_ORDER:
        lane_items = by_status.get(label, [])
        if label in COLLAPSED_TAIL:
            boxes.append(render_collapsed(label, lane_items))
            continue
        out = [box_top(label, len(lane_items))]
        if not lane_items:
            out.append(box_line("(empty)"))
        for it in lane_items:
            n = it["number"]
            if label == "Blocked":
                out.append(box_line(f"{reason_glyph_for(n)} #{n}  {it['title']}"))
                continue
            left = f"{glyph_for(n)} #{n}  {it['title']}"
            suffix = rebuild_suffix(it)
            if suffix:
                budget = 76 - visual_width(suffix) - 1
                if visual_width(left) > budget:
                    left = truncate_to(left, budget)
                pad = max(1, 76 - visual_width(left) - visual_width(suffix))
                out.append(box_line(left + (" " * pad) + suffix))
            else:
                out.append(box_line(left))
        out.append(box_bot())
        boxes.append("\n".join(out))
    return "\n".join(boxes)
