#!/usr/bin/env python3
"""Offline approval lifecycle tests: no board writes, workers or databases."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("approval", ROOT / "scripts/factory-approval.py")
approval = importlib.util.module_from_spec(spec)
spec.loader.exec_module(approval)
HEAD = "a" * 40
PLAN = {"human": [{"category": "auth", "why": "login"}], "needs_you": ["run live migration"]}
REQUEST = approval.request_for("x/y", 9, HEAD, approval.scope_for(PLAN))


def comment(body, second, login="owner", actor="User", source=3):
    at = f"2026-10-03T00:00:{second:02d}Z"
    return {"id": second, "body": body, "created_at": at, "updated_at": at,
            "user": {"login": login, "type": actor}, "source": source}


def evidence():
    return [comment("Reason tag: 🙋 needs you\n" + approval.marker(REQUEST), 1), comment("done", 2)]


class ApprovalTests(unittest.TestCase):
    def check(self, comments=None, expected=None, permissions=None):
        return approval.validate(comments if comments is not None else evidence(), expected or REQUEST,
                                 lambda login: (permissions or {"owner": "admin"}).get(login))

    def test_current_request_allows_solo_owner(self):
        self.assertTrue(self.check()["approved"])

    def red(self, approvers, alone=False):
        request = approval.request_for("x/y", 9, HEAD, approval.scope_for(PLAN), another=True)
        records = [comment("Reason tag: 🙋 needs you\n" + approval.marker(request), 1)]
        records += [comment("done", 2 + i, login=login) for i, login in enumerate(approvers)]
        return approval.validate(records, request, lambda login: "write", {"owner"}, lambda: alone)

    def test_red_change_needs_someone_other_than_its_author(self):
        verdict = self.red(["Owner"])
        self.assertFalse(verdict["approved"])
        self.assertIn("another person", verdict["why"])
        self.assertEqual(self.red(["Owner", "colleague"])["approver"], "colleague")

    def test_solo_owner_can_still_approve_a_red_change(self):
        self.assertTrue(self.red(["owner"], alone=True)["approved"])

    def test_only_red_holds_need_a_second_person(self):
        for category, want in (("auth", True), ("infra", True), ("tests", True), ("size", False), ("default", False)):
            self.assertEqual(approval.second_person({"human": [{"category": category, "why": "x"}]}), want, category)
        self.assertFalse(approval.second_person({"human": [], "needs_you": ["run it"]}))

    def test_request_without_the_second_person_mark_does_not_cover_a_red_change(self):
        self.assertFalse(self.check(expected=dict(REQUEST, second_person=True))["approved"])

    def test_old_approval_never_covers_new_head(self):
        self.assertFalse(self.check(expected=dict(REQUEST, head="b" * 40))["approved"])

    def test_done_before_processing_does_not_get_rebound_to_new_head(self):
        records = evidence()
        self.assertFalse(self.check(records, dict(REQUEST, head="c" * 40))["approved"])

    def test_changed_human_steps_revoke_same_head(self):
        newer = dict(REQUEST, scope=approval.scope_for(dict(PLAN, needs_you=["different operation"])))
        self.assertFalse(self.check(expected=newer)["approved"])

    def test_label_only_or_bare_done_is_not_approval(self):
        self.assertFalse(self.check([comment("done", 2)])["approved"])

    def test_new_block_invalidates_old_done_even_without_marker(self):
        self.assertFalse(self.check(evidence() + [comment("Reason tag: 🙋 needs a new decision", 3)])["approved"])

    def test_new_request_requires_new_done(self):
        newer = evidence() + [comment(approval.marker(REQUEST), 3)]
        self.assertFalse(self.check(newer)["approved"])
        newer.append(comment("Done!", 4))
        self.assertTrue(self.check(newer)["approved"])

    def test_wrong_pr_or_repository_is_rejected(self):
        for key, value in (("pr", 10), ("repo", "other/repo")):
            self.assertFalse(self.check(expected=dict(REQUEST, **{key: value}))["approved"])

    def test_untrusted_approval_and_request_are_rejected(self):
        for index in (0, 1):
            records = evidence()
            records[index]["user"]["login"] = "visitor"
            self.assertFalse(self.check(records)["approved"])
        self.assertFalse(self.check(permissions={"owner": "read"})["approved"])

    def test_verified_non_writer_cannot_replace_trusted_request(self):
        records = evidence() + [comment("Reason tag: 🙋 forged request", 3, login="visitor")]
        self.assertTrue(self.check(records, permissions={"owner": "admin", "visitor": "read"})["approved"])

    def test_bot_done_is_not_a_human_approval(self):
        records = evidence()
        records[1]["user"]["type"] = "Bot"
        self.assertFalse(self.check(records)["approved"])

    def test_missing_actor_or_head_holds(self):
        records = evidence()
        del records[1]["user"]["type"]
        self.assertFalse(self.check(records)["approved"])
        self.assertFalse(self.check(expected=dict(REQUEST, head=""))["approved"])

    def test_edited_request_or_done_holds(self):
        for index in (0, 1):
            records = evidence()
            records[index]["updated_at"] = "2026-10-03T00:00:05Z"
            self.assertFalse(self.check(records)["approved"])

    def test_done_on_another_thread_does_not_confirm_request(self):
        records = evidence()
        records[1]["source"] = 9
        self.assertFalse(self.check(records)["approved"])

    def test_new_pr_request_invalidates_issue_approval(self):
        self.assertFalse(self.check(evidence() + [comment(approval.marker(REQUEST), 3, source=9)])["approved"])

    def test_ambiguous_same_second_requests_hold(self):
        self.assertFalse(self.check(evidence() + [comment(approval.marker(REQUEST), 1, source=9)])["approved"])

    def test_repeat_checks_do_not_invalidate_approval(self):
        records = evidence()
        self.assertEqual(self.check(records), self.check(records))
        self.assertTrue(self.check(records)["approved"])

    def test_ui_done_label_does_not_change_scope(self):
        self.assertEqual(approval.scope_for(PLAN), approval.scope_for(dict(PLAN, done=True)))

    def test_missing_time_and_malformed_marker_hold(self):
        records = evidence()
        del records[0]["created_at"]
        self.assertFalse(self.check(records)["approved"])
        records = evidence()
        records[0]["body"] = "approval-request: {broken"
        self.assertFalse(self.check(records)["approved"])


class GitHubTests(unittest.TestCase):
    def setUp(self):
        self.github = approval.GitHub("x/y")
        self.pr_page = {"data": {"repository": {"defaultBranchRef": {"name": "main"},
            "pullRequest": {"headRefOid": HEAD, "state": "OPEN", "baseRefName": "main", "body": "",
            "closingIssuesReferences": {"pageInfo": {"hasNextPage": False, "endCursor": None},
                "nodes": [{"number": 3, "repository": {"nameWithOwner": "x/y"}}]}}}}}
        self.calls = []
        self.records = evidence()
        self.permission_error = False
        def read(*args):
            self.calls.append(args)
            if "graphql" in args:
                return [self.pr_page]
            if "collaborators" in args[-1]:
                if self.permission_error:
                    raise ValueError("unavailable")
                return {"permission": "admin"}
            if "/issues/3/" in args[-1]:
                # Approval is on page 2; taking only the first page would hold.
                return [[self.records[0]], self.records[1:]]
            if "/issues/9/" in args[-1]:
                return [[]]
            raise AssertionError(args)
        self.github.read = read

    def test_paginated_comments_and_current_permission_are_used(self):
        self.assertTrue(self.github.check(9, HEAD, REQUEST["scope"])["approved"])
        self.assertTrue(any("--paginate" in c for c in self.calls))
        self.assertTrue(any("/collaborators/owner/permission" in c[-1] for c in self.calls))

    def red_check(self, collaborators, **pr_fields):
        """A red change the owner approved, read through the GitHub client."""
        self.pr_page["data"]["repository"]["pullRequest"].update(pr_fields)
        self.records[0]["body"] = approval.marker(dict(REQUEST, second_person=True))
        base = self.github.read
        people = [[{"login": login, "type": kind, "permissions": {"push": push}} for login, kind, push in collaborators]]
        self.github.read = lambda *args: people if "/collaborators?" in args[-1] else base(*args)
        return self.github.check(9, HEAD, REQUEST["scope"], another=True)["approved"]

    def test_pr_opened_or_committed_by_the_approver_needs_another_person(self):
        team = [("owner", "User", True), ("colleague", "User", True)]
        opened = {"author": {"login": "owner", "__typename": "User"}}
        bot = {"login": "factory", "__typename": "Bot"}
        commit = {"commit": {"authors": {"nodes": [{"user": None}, {"user": {"login": "Owner"}}]}}}
        self.assertFalse(self.red_check(team, **opened))
        self.assertFalse(self.red_check(team, author=bot, commits={"nodes": [commit]}))
        self.assertTrue(self.red_check(team, author=bot, commits={"nodes": []}))

    def test_bots_and_readers_do_not_count_as_another_person(self):
        others = [("owner", "User", True), ("factory[bot]", "Bot", True), ("visitor", "User", False)]
        self.assertTrue(self.red_check(others, author={"login": "owner", "__typename": "User"}))

    def test_changed_remote_head_holds(self):
        self.pr_page["data"]["repository"]["pullRequest"]["headRefOid"] = "b" * 40
        self.assertFalse(self.github.check(9, HEAD, REQUEST["scope"])["approved"])

    def test_incomplete_link_pagination_is_not_accepted(self):
        self.pr_page["data"]["repository"]["pullRequest"]["closingIssuesReferences"]["pageInfo"]["hasNextPage"] = True
        with self.assertRaises(ValueError):
            self.github.check(9, HEAD, REQUEST["scope"])

    def test_unlinked_issue_cannot_supply_approval(self):
        self.assertFalse(self.github.check(9, HEAD, REQUEST["scope"], issue=77)["approved"])

    def non_default_base(self, body):
        # GitHub leaves closingIssuesReferences empty for PRs into a non-default base (#63).
        pr = self.pr_page["data"]["repository"]["pullRequest"]
        pr["baseRefName"], pr["body"] = "staging", body
        pr["closingIssuesReferences"]["nodes"] = []

    def test_non_default_base_takes_closing_keywords_from_body(self):
        self.non_default_base("Ships login.\n\nCloses #3")
        self.assertTrue(self.github.check(9, HEAD, REQUEST["scope"], issue=3)["approved"])

    def test_non_default_base_without_closing_keyword_is_unlinked(self):
        self.non_default_base("Related to #3, see x/y#3 discussion")
        self.assertFalse(self.github.check(9, HEAD, REQUEST["scope"], issue=3)["approved"])

    def test_non_default_base_ignores_other_repository_references(self):
        self.non_default_base("Fixes other/repo#3")
        self.assertFalse(self.github.check(9, HEAD, REQUEST["scope"], issue=3)["approved"])

    def test_non_default_base_accepts_same_repository_form(self):
        self.non_default_base("resolved: X/Y#3")
        self.assertTrue(self.github.check(9, HEAD, REQUEST["scope"], issue=3)["approved"])

    def test_default_base_ignores_body_keywords(self):
        self.pr_page["data"]["repository"]["pullRequest"]["closingIssuesReferences"]["nodes"] = []
        self.pr_page["data"]["repository"]["pullRequest"]["body"] = "Closes #3"
        self.assertFalse(self.github.check(9, HEAD, REQUEST["scope"], issue=3)["approved"])

    def test_unreadable_permission_never_approves(self):
        self.permission_error = True
        self.assertFalse(self.github.check(9, HEAD, REQUEST["scope"])["approved"])


class DependencyIntegrationTests(unittest.TestCase):
    def test_live_planner_resume_requires_current_trusted_request(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            records = evidence()
            records.append(comment("Reason tag: 🙋 forged request", 3, login="visitor"))
            issue = {"number": 3, "title": "Login", "state": "OPEN", "body": "## Blocked by\n- None.",
                     "labels": {"nodes": [{"name": "needs-you:done"}, {"name": "needs-you"}]},
                     "comments": {"nodes": [{"body": c["body"]} for c in records]}}
            fixture = {"records": records, "head": HEAD, "issue": issue}
            fixture_path = work / "fixture.json"
            stub = work / "gh"
            stub.write_text('''#!/usr/bin/env python3
import json, os, sys
f=json.load(open(os.environ["APPROVAL_FIXTURE"]))
args=" ".join(sys.argv[1:])
if "issues(states:OPEN" in args:
    out=[{"data":{"repository":{"issues":{"nodes":[f["issue"]],"pageInfo":{"hasNextPage":False,"endCursor":None}}}}}]
elif "graphql" in args:
    out=[{"data":{"repository":{"defaultBranchRef":{"name":"main"},"pullRequest":{"headRefOid":f["head"],"state":"OPEN","baseRefName":"main","body":"","closingIssuesReferences":{"pageInfo":{"hasNextPage":False},"nodes":[{"number":3,"repository":{"nameWithOwner":"x/y"}}]}}}}}]
elif "/issues/3/comments" in args:
    out=[f["records"]]
elif "/issues/9/comments" in args:
    out=[[]]
elif "/collaborators/owner/permission" in args:
    out={"permission":"admin"}
elif "/collaborators/visitor/permission" in args:
    out={"permission":"read"}
else:
    sys.exit(1)
print(json.dumps(out))
''')
            stub.chmod(0o755)
            env = dict(os.environ, PATH=str(work) + os.pathsep + os.environ["PATH"], APPROVAL_FIXTURE=str(fixture_path), FACTORY_GITHUB_RETRY_DELAY="0", FACTORY_GITHUB_HALT_FILE=str(work / "halt.json"))
            def deps():
                fixture_path.write_text(json.dumps(fixture))
                run = subprocess.run([str(ROOT / "scripts/factory-deps.sh"), "--repo", "x/y"], env=env,
                                     capture_output=True, text=True, check=True)
                return json.loads(run.stdout)["3"]
            self.assertTrue(deps()["needsYouDone"], "current approval resumes even after an outsider fake block")
            fixture["head"] = "b" * 40
            self.assertFalse(deps()["needsYouDone"], "new code must never inherit old done or label")
            self.assertTrue(deps().get("approvalRefresh"), "stale request must be sent for fresh review/request")
            fixture["head"] = HEAD
            fixture["records"].append(comment("Reason tag: 🙋 a new maintainer request", 4))
            self.assertFalse(deps()["needsYouDone"], "a newer maintainer request must block resume")


if __name__ == "__main__":
    unittest.main()
