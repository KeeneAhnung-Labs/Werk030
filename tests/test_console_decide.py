#!/usr/bin/env python3
"""The headless decide command leaves proposed cards to the console, which also updates GitHub (FBR-13)."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
FACTORY = ROOT / "factory-cli/target/release/factory"

DOCKER = """#!/bin/bash
echo "${@: -1}" >> "$LOG"
case "${@: -1}" in
  "SELECT status"*) echo pending ;;
  "SELECT org_id"*) echo "$META" ;;
esac
"""


class Decide(unittest.TestCase):
    def decide(self, meta):
        with tempfile.TemporaryDirectory() as tmp:
            docker = Path(tmp, "docker")
            docker.write_text(DOCKER)
            docker.chmod(0o755)
            log = Path(tmp, "log")
            done = subprocess.run(
                [FACTORY, "factory-approval", "decide", "some-id", "approved"], capture_output=True, text=True,
                env={**os.environ, "PATH": f"{tmp}:{os.environ['PATH']}", "LOG": str(log), "META": meta})
            return done, "UPDATE approval_requests" in log.read_text()

    def test_a_proposed_card_is_refused_and_nothing_is_written(self):
        done, wrote = self.decide("org|spec-approval|12")
        self.assertEqual((done.returncode, wrote), (1, False))
        self.assertIn("decide it in the console", done.stderr)

    def test_a_question_is_refused_because_it_needs_an_answer(self):
        done, wrote = self.decide("org|agent-ask|")
        self.assertEqual((done.returncode, wrote), (1, False))
        self.assertIn("needs an answer", done.stderr)

    def test_a_delivery_is_refused_because_its_proof_is_in_the_console(self):
        done, wrote = self.decide("org|business-acceptance|")
        self.assertEqual((done.returncode, wrote), (1, False))

    def test_other_approvals_are_still_decided(self):
        for meta in ("org|launch-review|", "org|spec-approval|"):
            with self.subTest(meta=meta):
                done, wrote = self.decide(meta)
                self.assertEqual((done.returncode, wrote), (0, True), done.stderr)


if __name__ == "__main__":
    unittest.main()
