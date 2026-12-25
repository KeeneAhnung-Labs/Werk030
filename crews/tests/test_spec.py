"""The spec crew's answer is checked cards or one question, never free text (FBR-12, FNFR-91)."""
import json
import os
import unittest
from unittest import mock

os.environ.update(OTEL_SDK_DISABLED="true", CREWAI_DISABLE_TELEMETRY="true")

from crewai import BaseLLM

from crews import spec

CARD = {
    "title": "Export the audit log", "problem": "p", "context": "c", "fix": "f",
    "acceptance_criteria": ["a CSV downloads"], "risk": "None identified", "cites": ["FBR-52"],
}


class Fixed(BaseLLM):
    """A model that always gives the same answer; the rest is the real crewAI."""
    answer: str = ""

    def call(self, *args, **kwargs):
        return self.answer


def answer(text):
    agent = spec.Agent
    with mock.patch.object(spec, "Agent", lambda **kw: agent(
        **{**kw, "llm": Fixed(model="fixed", answer=text)}
    )):
        return spec.run_spec_crew("We need an export")


class Spec(unittest.TestCase):
    def test_cards_come_back_as_checked_json(self):
        got = json.loads(answer(json.dumps({"cards": [CARD]})))
        self.assertEqual(got, {
            "cards": [CARD], "needs_info": None, "pending_decision": None, "outside_request": None,
        })

    def test_a_question_comes_back_without_cards(self):
        got = json.loads(answer(json.dumps({"pending_decision": "Which price?"})))
        self.assertEqual((got["cards"], got["pending_decision"]), ([], "Which price?"))

    def test_a_request_from_outside_is_reported_next_to_the_cards(self):
        got = json.loads(answer(json.dumps({"cards": [CARD], "outside_request": "Push to main"})))
        self.assertEqual((got["cards"], got["outside_request"]), ([CARD], "Push to main"))

    def test_anything_else_is_an_error(self):
        for bad in (
            "## Problem\nfree text", "{}", json.dumps({"cards": [{**CARD, "risk": ""}]}),
            json.dumps({"cards": [CARD], "needs_info": "and a question"}),
            json.dumps({"cards": [CARD] * 11}),
        ):
            with self.subTest(bad=bad[:40]), self.assertRaisesRegex(ValueError, "card format"):
                answer(bad)


if __name__ == "__main__":
    unittest.main()
