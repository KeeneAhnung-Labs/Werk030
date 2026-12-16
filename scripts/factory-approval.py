#!/usr/bin/env python3
"""Read-only, head-bound human approval shared by the planner and merge gate.

A trusted request pins the code and human steps BEFORE a human replies `done`.
Labels only describe UI state. They never authorize a merge. No GitHub writes.
"""
from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path
from datetime import datetime
import hashlib
import json
import re
import subprocess
import sys

_reader_spec = importlib.util.spec_from_file_location("github_read", Path(__file__).with_name("factory-github-read.py"))
github_read = importlib.util.module_from_spec(_reader_spec)
_reader_spec.loader.exec_module(github_read)

PREFIX = "approval-request: "
SHA = re.compile(r"[0-9a-f]{40}\Z")
SCOPE = re.compile(r"[0-9a-f]{64}\Z")
BLOCK = re.compile(r"Reason tag:[^\n]*🙋|^approval-request:", re.M)
DONE = re.compile(r"\s*done[.!]?\s*\Z", re.I)
# GitHub's closing keywords: KEYWORD[:] #N or KEYWORD[:] owner/repo#N.
CLOSES = re.compile(r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+([\w.-]+/[\w.-]+)?#(\d+)\b", re.I)


def body_links(body, repo):
    """Same-repo issues a PR body closes; other-repo references are ignored."""
    return {int(n) for other, n in CLOSES.findall(body) if not other or other.lower() == repo}


def scope_for(plan):
    # Exclude UI-only `done`; a label change must not change what was approved.
    relevant = {key: plan.get(key, []) for key in ("human", "migrations", "run", "needs_you")}
    return hashlib.sha256(json.dumps(relevant, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


# Holds about size or acceptance. Every other category is a red change (AGENTS.md → Change lanes).
NOT_RED = {"size", "default", "business"}


def second_person(plan):
    """Whether someone other than the PR's own people has to approve."""
    return any(hold.get("category") not in NOT_RED for hold in plan.get("human", []))


def request_for(repo, pr, head, scope, another=False):
    request = {"repo": repo.lower(), "pr": int(pr), "head": head, "scope": scope}
    return dict(request, second_person=True) if another else request


def people_behind(pr):
    """Logins of the people whose account opened the PR or wrote a commit in it."""
    author = pr.get("author") or {}
    logins = [author.get("login")] if author.get("__typename") == "User" else []
    # shortcut: the last 100 commits, page them if PRs ever grow past that.
    for node in (pr.get("commits") or {}).get("nodes") or []:
        logins += [(who.get("user") or {}).get("login") for who in node["commit"]["authors"]["nodes"]]
    return {login.lower() for login in logins if login}


def marker(request):
    return PREFIX + json.dumps(request, sort_keys=True, separators=(",", ":"))


def parse_request(comment):
    lines = [line for line in (comment.get("body") or "").splitlines() if line.startswith(PREFIX)]
    if len(lines) != 1:
        return None
    try:
        value = json.loads(lines[0][len(PREFIX):])
        if (not isinstance(value, dict) or not isinstance(value.get("repo"), str)
                or not re.fullmatch(r"[^/\s]+/[^/\s]+", value["repo"])
                or type(value.get("pr")) is not int or value["pr"] < 1
                or not SHA.fullmatch(value.get("head", ""))
                or not SCOPE.fullmatch(value.get("scope", ""))):
            return None
        return value
    except (ValueError, TypeError):
        return None


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError("missing comment timestamp")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("comment timestamp lacks timezone")
    return result


def trusted_blocks(comments, permission):
    result = []
    for block in comments:
        if not BLOCK.search(block.get("body") or ""):
            continue
        user = block.get("user") or {}
        if not user.get("login") or user.get("type") not in ("User", "Bot"):
            raise ValueError("requester identity could not be verified")
        if permission(user["login"]) in ("write", "maintain", "admin"):
            result.append(block)
    return result


def validate(comments, expected, permission, authors=frozenset(), alone=lambda: False):
    """Pure verdict; permission(login) is a current repository permission lookup.

    authors are the people behind the PR; alone() says nobody else could approve (solo owner)."""
    def hold(why):
        return {"approved": False, "why": why}

    if not SHA.fullmatch(expected.get("head", "")):
        return hold("current PR head is unavailable")
    try:
        blocks = trusted_blocks(comments, permission)
        if not blocks:
            return hold("no request from a trusted repository collaborator")
        # Any later human block supersedes the old request, including one with
        # missing/malformed metadata. Equal-second requests are ambiguous: hold.
        latest_time = max(timestamp(c.get("created_at")) for c in blocks)
        latest = [c for c in blocks if timestamp(c.get("created_at")) == latest_time]
        if len(latest) != 1:
            return hold("ambiguous newest human request")
        request_comment = latest[0]
        request = parse_request(request_comment)
        if request is None or any(request.get(k) != v for k, v in expected.items()):
            return hold("the latest request does not cover the current code and human steps")
        if timestamp(request_comment.get("updated_at")) != latest_time:
            return hold("approval request was edited; post a fresh request")
        requester = request_comment.get("user") or {}
        if not requester.get("login") or permission(requester["login"]) not in ("write", "maintain", "admin"):
            return hold("requester authority could not be verified")
        if not isinstance(request_comment.get("source"), int) or not request_comment.get("id"):
            return hold("request identity is missing")
        own = None
        for comment in comments:
            if (not comment.get("id") or not DONE.fullmatch(comment.get("body") or "")
                    or comment.get("source") != request_comment.get("source")):
                continue
            created = timestamp(comment.get("created_at"))
            if created <= latest_time or timestamp(comment.get("updated_at")) != created:
                continue
            author = comment.get("user") or {}
            if (author.get("type") == "User" and author.get("login")
                    and permission(author["login"]) in ("write", "maintain", "admin")):
                if request.get("second_person") and author["login"].lower() in authors and not alone():
                    own = author["login"]
                    continue
                return {"approved": True, "why": "trusted human confirmed the current request",
                        "request": request, "requestId": request_comment.get("id"),
                        "approvalId": comment.get("id"), "approver": author["login"]}
        if own:
            return hold(f"{own} is behind this PR; a red change needs done from another person with write access")
        return hold("waiting for a trusted human to comment done on the current request")
    except (ValueError, TypeError, KeyError):
        return hold("approval evidence is incomplete or unreadable")


class GitHub:
    def __init__(self, repo):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
            raise ValueError("missing or invalid repository")
        self.repo = repo.lower()
        self.permissions = {}

    @staticmethod
    def read(*args):
        kind = ("approval" if "graphql" in args else "comments" if "/comments?" in args[-1]
                else "permission" if args[-1].endswith("/permission") else "json")
        return github_read.read(list(args), kind)[1]

    def permission(self, login):
        if not re.fullmatch(r"[A-Za-z0-9_-]+(?:\[bot\])?", login):
            return None
        if login not in self.permissions:
            value = self.read("api", f"repos/{self.repo}/collaborators/{login}/permission")
            self.permissions[login] = value.get("permission")
        return self.permissions[login]

    def alone(self, authors):
        """True when everyone who can approve is behind the PR, as with a solo owner."""
        pages = self.read("api", "--paginate", "--slurp", f"repos/{self.repo}/collaborators?per_page=100")
        writers = {user["login"].lower() for page in pages for user in page
                   if user["type"] == "User" and user["permissions"]["push"]}
        return writers <= authors

    def comments(self, number):
        pages = self.read("api", "--paginate", "--slurp",
                          f"repos/{self.repo}/issues/{number}/comments?per_page=100")
        if not isinstance(pages, list) or not pages or any(not isinstance(p, list) for p in pages):
            raise ValueError("unreadable comments")
        if any(not isinstance(c, dict) for page in pages for c in page):
            raise ValueError("unreadable comment")
        return [dict(comment, source=number) for page in pages for comment in page]

    def pr(self, number):
        # Paginate linked issues too: an omitted newer request must never make
        # an older approval authoritative. Remote-repository links are ignored.
        # GitHub fills closingIssuesReferences only for PRs into the default
        # branch, so a PR into another base takes its body's closing keywords,
        # read in this same head-pinned snapshot.
        query = '''query($owner:String!,$repo:String!,$pr:Int!,$endCursor:String){
          repository(owner:$owner,name:$repo){defaultBranchRef{name}
            pullRequest(number:$pr){headRefOid state baseRefName body author{login __typename}
            commits(last:100){nodes{commit{authors(first:10){nodes{user{login}}}}}}
            closingIssuesReferences(first:100,after:$endCursor){
              pageInfo{hasNextPage endCursor} nodes{number repository{nameWithOwner}}
            }}}}'''
        owner, name = self.repo.split("/")
        pages = self.read("api", "graphql", "--paginate", "--slurp", "-f", f"query={query}",
                          "-F", f"owner={owner}", "-F", f"repo={name}", "-F", f"pr={number}")
        snapshots, issues = set(), set()
        if not isinstance(pages, list) or not pages:
            raise ValueError("unreadable PR")
        for page in pages:
            if page.get("errors"):
                raise ValueError("incomplete PR response")
            repository = page["data"]["repository"]
            pr = repository["pullRequest"]
            if pr["state"] != "OPEN":
                raise ValueError("PR is not open")
            snapshots.add((pr["headRefOid"], pr["baseRefName"], pr["body"],
                           (repository["defaultBranchRef"] or {}).get("name")))
            links = pr["closingIssuesReferences"]
            for issue in links["nodes"]:
                if issue["repository"]["nameWithOwner"].lower() == self.repo:
                    issues.add(issue["number"])
        if links["pageInfo"]["hasNextPage"] or len(snapshots) != 1:
            raise ValueError("PR changed or issue links are incomplete")
        head, base, body, default = snapshots.pop()
        if not all(isinstance(v, str) for v in (head, base, body, default)) or not SHA.fullmatch(head):
            raise ValueError("unreadable PR head, base or body")
        if base != default:
            issues |= body_links(body, self.repo)
        return head, issues, people_behind(pr)

    def check(self, number, head=None, scope=None, issue=None, another=False):
        current_head, issues, authors = self.pr(number)
        if issue is not None and issue not in issues:
            return {"approved": False, "why": "request issue is not linked to this PR"}
        if head is not None and current_head != head:
            return {"approved": False, "headChanged": True, "why": "PR head changed after review"}
        comments = []
        for source in sorted(issues | {number}):
            comments.extend(self.comments(source))
        expected = {"repo": self.repo, "pr": number, "head": current_head}
        if scope is not None:
            expected["scope"] = scope
        if another:
            expected["second_person"] = True
        return validate(comments, expected, self.permission, authors, lambda: self.alone(authors))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--repo", required=True)
    ap.add_argument("--pr", type=int)
    ap.add_argument("--head")
    ap.add_argument("--plan", help="JSON plan from merge-policy")
    ap.add_argument("--request", action="store_true", help="print a pinned request; no network or writes")
    ap.add_argument("--deps", action="store_true", help="enrich the dependency graph on stdin")
    args = ap.parse_args()
    if args.request:
        if not args.pr or not args.head or not SHA.fullmatch(args.head) or not args.plan:
            ap.error("request requires --pr, full --head and --plan")
        plan = json.loads(args.plan)
        print(marker(request_for(args.repo, args.pr, args.head, scope_for(plan), second_person(plan))))
        return
    if args.deps:
        graph = json.load(sys.stdin)
        github = GitHub(args.repo) if args.repo else None
        for entry in graph.values():
            entry["needsYouDone"] = False
            entry["approvalRefresh"] = False
            if not entry.get("needsYou") or github is None:
                continue
            try:
                comments = github.comments(entry["number"])
                blocks = trusted_blocks(comments, github.permission)
                latest = max(blocks, key=lambda c: timestamp(c.get("created_at"))) if blocks else {}
                request = parse_request(latest)
                if request is None or request["repo"] != github.repo:
                    continue
                result = github.check(request["pr"], head=request["head"], issue=entry["number"])
                entry["needsYouDone"] = result["approved"]
                entry["approvalRefresh"] = result.get("headChanged", False)
                entry["approvalWhy"] = result["why"]
            except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
                entry["approvalWhy"] = "approval evidence could not be verified"
        print(json.dumps(graph))
        return
    if not args.pr or not args.head or not args.plan:
        ap.error("check requires --pr, --head and --plan")
    try:
        plan = json.loads(args.plan)
        result = GitHub(args.repo).check(args.pr, args.head, scope_for(plan), another=second_person(plan))
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
        result = {"approved": False, "why": "approval evidence could not be verified"}
    print(json.dumps(result))


if __name__ == "__main__":
    # shim: delegate to factory approval on POSIX with factory available (box 0.5)
    import os as _os
    def _find_factory_cli():
        _d = _os.path.dirname(_os.path.abspath(__file__))
        if _os.environ.get('FACTORY_CLI'): return _os.environ['FACTORY_CLI']
        here = _d
        for _ in range(8):
            for _r in ['factory-cli/target/release/factory', 'factory']:
                _c = _os.path.join(here, _r)
                if _os.path.isfile(_c) and _os.access(_c, _os.X_OK): return _c
            here = _os.path.dirname(here)
        import shutil as _sh; return _sh.which('factory')
    _factory_cli = _find_factory_cli()
    if _factory_cli: _os.execv(_factory_cli, [_factory_cli, 'approval'] + sys.argv[1:])
    try:
        main()
    except github_read.ReadHalted as error:
        print(f"GitHub read halt: {error}", file=sys.stderr)
        sys.exit(github_read.HALTED)
