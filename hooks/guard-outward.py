#!/usr/bin/env python3
"""PreToolUse(Bash) guard: an agent never merges, approves, releases or publishes, and never writes `done`.

The lanes run with the machine's own `gh` login, so without this a worker that obeys hostile text could merge,
approve or publish as the person, or write the `done` that the merge gate reads as their approval (FRN-02,
FRN-08, FBR-31). The merge gate is unaffected: it calls `gh` itself, not through the Bash tool.

It stops the plain command, not a script that hides one; branch rules on the host are the real boundary.
FACTORY_ALLOW_OUTWARD=1 in Claude Code's environment turns it off for a session.
The same rules as factory-cli/src/hook/guard_outward.rs. Its own errors never block a tool call.
"""
import importlib.util
import json
import os
import re
import sys

PREFIXES = {"sudo", "command", "env", "exec", "nohup", "time", "then", "do", "else", "!", "{"}
ASSIGNMENT = re.compile(r"[A-Za-z0-9_]+=")
PACKAGE_MANAGERS = {"npm", "pnpm", "yarn", "bun", "cargo", "uv", "poetry"}
REASON = ("Blocked by guard-outward: an agent may not %s. Merge only through factory-merge-gate.sh; "
          "approving and publishing are a person's job. If the user really wants this, ask them to run it, "
          "or start Claude Code with FACTORY_ALLOW_OUTWARD=1.")


def _segments():
    """The shell splitter of guard-protected-push.py, which is installed next to this file."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "guard-protected-push.py")
    spec = importlib.util.spec_from_file_location("push_guard", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.segments


def words(args):
    """The arguments that are not flags, nor the value of a flag that names the repository."""
    out, skip = [], False
    for a in args:
        if skip:
            skip = False
        elif a in ("-R", "--repo", "--hostname"):
            skip = True
        elif not a.startswith("-"):
            out.append(a)
    return out


def values(args, short, long):
    """The values a flag was given: `-b x`, `--body x`, `--body=x`, `-bx`."""
    out = []
    for i, a in enumerate(args):
        if a in (short, long):
            out += args[i + 1:i + 2]
        elif a.startswith(long + "="):
            out.append(a[len(long) + 1:])
        elif not a.startswith("--") and a.startswith(short) and len(a) > len(short):
            out.append(a[len(short):])
    return out


def is_done(body):
    """What the merge gate reads as a person's approval (factory-approval.py, DONE)."""
    return re.fullmatch(r"\s*done[.!]?\s*", body, re.I) is not None


def gh(args):
    w = words(args) + ["", ""]
    if w[:2] == ["pr", "merge"]:
        return "merge a pull request"
    if w[:2] == ["pr", "review"] and ("--approve" in args or "-a" in args):
        return "approve a pull request"
    if w[0] == "release" and w[1] in ("create", "upload", "edit"):
        return "publish a release"
    if w[0] in ("pr", "issue") and w[1] == "comment" and any(map(is_done, values(args, "-b", "--body"))):
        return "write the `done` that approves"
    return api(args) if w[0] == "api" else None


def api(args):
    fields = values(args, "-f", "--raw-field") + values(args, "-F", "--field")
    method = values(args, "-X", "--method")
    writes = method[0].upper() != "GET" if method else bool(fields) or any(a.startswith("--input") for a in args)

    def has(needle):
        return any(needle in a for a in args)

    def ends(tail):
        return any(a.rstrip("/").endswith(tail) for a in args)

    if has("mergePullRequest") or has("enablePullRequestAutoMerge"):
        return "merge a pull request"
    if has("APPROVE"):
        return "approve a pull request"
    if not writes:
        return None
    if (has("/pulls/") and ends("/merge")) or ends("/merges"):
        return "merge a pull request"
    if has("/releases"):
        return "publish a release"
    if any(f.startswith("body=") and is_done(f[5:]) for f in fields):
        return "write the `done` that approves"
    return None


def refused(command, segments, depth=0):
    """What the command would do that only a person may, else None."""
    for tokens in segments(command):
        while tokens and (tokens[0] in PREFIXES or ASSIGNMENT.match(tokens[0])):
            tokens = tokens[1:]
        if not tokens:
            continue
        name, args = os.path.basename(tokens[0]), tokens[1:]
        what = None
        if name in ("bash", "sh", "zsh") and depth < 2:
            for i, a in enumerate(args[:-1]):
                if a.startswith("-") and not a.startswith("--") and "c" in a:
                    what = refused(args[i + 1], segments, depth + 1)
                    break
        elif name == "gh":
            what = gh(args)
        elif name in PACKAGE_MANAGERS and "publish" in words(args)[:2] and "--dry-run" not in args:
            what = "publish a package"
        elif (name == "twine" and words(args)[:1] == ["upload"]) or (name == "gem" and words(args)[:1] == ["push"]):
            what = "publish a package"
        if what:
            return what
    return None


def main():
    try:
        if os.environ.get("FACTORY_ALLOW_OUTWARD") == "1":
            return
        command = (json.loads(sys.stdin.read() or "{}").get("tool_input") or {}).get("command")
        if not isinstance(command, str):
            return
        what = refused(command, _segments())
        if what:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse",
                                                     "permissionDecision": "deny",
                                                     "permissionDecisionReason": REASON % what}}))
    except Exception:
        pass  # a broken guard must never block unrelated work


if __name__ == "__main__":
    main()
