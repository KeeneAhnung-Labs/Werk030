"""Helpers shared by visual.py and its modules: the skill folder, git, safe paths, HTML escape."""

from __future__ import annotations

import subprocess
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1]


def git(*args: str, cwd: Path | None = None, check: bool = True) -> str:
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)}: {r.stderr.strip()}")
    return r.stdout if r.returncode == 0 else ""


def portable_path(p, root: Path) -> str:
    """A path safe to publish: repo-relative inside `root`, `~/…` under home, else the bare name.
    Never leaks a machine-local absolute path (user name, worktree, tmp dir) into a page."""
    if not p:
        return ""
    p = Path(p)
    if not p.is_absolute():
        return p.as_posix()
    for base, prefix in ((root, ""), (Path.home(), "~/")):
        try:
            return prefix + p.resolve().relative_to(Path(base).resolve()).as_posix()
        except ValueError:
            pass
    return p.name



def escape(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
