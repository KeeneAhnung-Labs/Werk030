#!/usr/bin/env python3
"""cleanup-wt's pure half: the keep/remove policy and the argument parser. No git, no I/O.

Not a hook of its own: cleanup-wt.py loads it by path. The leading underscore keeps it out
of the installers' guard-hook count. Stdlib only.
"""

KEEP, REMOVE, REVIEW = "KEEP", "REMOVE", "REVIEW"


# ---- policy (pure) ----------------------------------------------------------

def keep(reason, bucket=KEEP):
    return {"bucket": bucket, "reason": reason, "remove_worktree": False, "wip": False, "delete_branch": False}


def classify_local(f, protected, force=False, auto=False):
    """First match wins. A branch is deleted only when merged and clean: unmerged work always keeps a ref."""
    wt = f.get("worktree")
    if f["branch"] and f["branch"] in protected:
        return keep("protected branch " + f["branch"])
    if wt and wt["current"]:
        return keep("the worktree this command runs in")
    if wt and wt["locked"] and not force:
        return keep("locked worktree (a live agent)")
    if f.get("open_pr") is not None and not force:
        return keep("open PR #%s" % f["open_pr"])
    if wt and wt["fresh"] and not force:
        return keep("worktree added <24h ago, no commits yet")
    dirty = bool(wt and wt["dirty"])
    if dirty and auto:
        return keep("uncommitted changes (hook mode never wip-commits)")
    if f.get("merged"):
        if dirty:  # the wip commit is new work, so the branch stops being merged: keep it
            return {"bucket": REMOVE, "reason": "merged: %s; dirty -> wip-commit, keep branch" % f["merged"],
                    "remove_worktree": bool(wt), "wip": True, "delete_branch": False}
        return {"bucket": REMOVE, "reason": "merged: " + f["merged"], "remove_worktree": bool(wt),
                "wip": False, "delete_branch": bool(f["branch"])}
    if wt and (wt["stray"] or force):
        why = "outside .claude/worktrees/" if wt["stray"] else "unmerged, --force"
        save = dirty or not f["branch"]  # a detached HEAD gets a branch so its commits stay reachable
        return {"bucket": REMOVE, "reason": "%s -- remove folder, keep branch%s" % (why, " (wip-commit first)" if dirty else ""),
                "remove_worktree": True, "wip": save, "delete_branch": False}
    if f.get("today"):
        return keep("unmerged, committed today")
    return keep("unmerged -- review it", REVIEW)


def classify_remote(f, protected):
    if f["branch"] in protected:
        return keep("protected branch " + f["branch"])
    if f.get("open_pr") is not None:
        return keep("open PR #%s" % f["open_pr"])
    if not f.get("gh"):
        return keep("gh unavailable -- cannot rule out an open PR")
    if f.get("merged"):
        return {"bucket": REMOVE, "reason": "merged: " + f["merged"], "delete_branch": True}
    if f.get("today"):
        return keep("unmerged, committed today")
    return keep("unmerged -- review it", REVIEW)


def parse_args(argv):
    a = {"apply": False, "force": False, "auto": False, "post_merge": False, "fetch": None,
         "local": True, "remote": True, "tsv": None, "bases": [], "help": False}
    it = iter(argv)
    for arg in it:
        if arg == "--apply":
            a["apply"] = True
        elif arg == "--force":
            a["force"] = True
        elif arg == "--auto":
            a["auto"] = True
        elif arg == "--post-merge":
            a["post_merge"] = True
        elif arg == "--fetch":
            a["fetch"] = True
        elif arg == "--no-fetch":
            a["fetch"] = False
        elif arg == "--local-only":
            a["remote"] = False
        elif arg == "--remote-only":
            a["local"] = False
        elif arg == "--tsv":
            a["tsv"] = next(it)
        elif arg == "--base":
            a["bases"].append(next(it))
        elif arg in ("-h", "--help"):
            a["help"] = True
        else:
            raise RuntimeError("unknown argument: " + arg)
    if a["auto"] or a["post_merge"]:
        a.update(apply=True, force=False, remote=False, fetch=bool(a["fetch"]), quiet=True)
        a["auto_gate"] = a["auto"]
        a["auto"] = True  # never wip-commit in hook modes
    elif a["fetch"] is None:
        a["fetch"] = True
    return a
