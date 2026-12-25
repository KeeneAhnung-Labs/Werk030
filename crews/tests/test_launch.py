"""The launch crew's answer is four drafts or one question, never free text (FBR-30, FNFR-91)."""
import json
import os
import unittest
from unittest import mock

os.environ.update(OTEL_SDK_DISABLED="true", CREWAI_DISABLE_TELEMETRY="true")

from crewai import BaseLLM

from crews import launch

DRAFTS = {"release_note": "r", "changelog": "c", "social_post": "s", "customer_message": "m"}


class Fixed(BaseLLM):
    """A model that always gives the same answer; the rest is the real crewAI."""
    answer: str = ""
    asked: list = []

    def call(self, messages, *args, **kwargs):
        Fixed.asked.append(str(messages))
        return self.answer


def answer(text, **kwargs):
    agent = launch.Agent
    Fixed.asked = []
    with mock.patch.object(launch, "Agent", lambda **kw: agent(
        **{**kw, "llm": Fixed(model="fixed", answer=text)}
    )):
        return launch.run_launch_crew("PR text", **kwargs)


class Launch(unittest.TestCase):
    def test_drafts_come_back_as_checked_json(self):
        got = json.loads(
            answer(json.dumps({"drafts": DRAFTS}), locale="de", brand_voice="Short and dry.")
        )
        self.assertEqual(got, {"drafts": DRAFTS, "needs_info": None, "outside_request": None})
        self.assertIn("Short and dry.", Fixed.asked[0])
        self.assertIn("`de`", Fixed.asked[0])

    def test_a_question_comes_back_without_drafts(self):
        got = json.loads(answer(json.dumps({"needs_info": "Who is it for?"})))
        self.assertEqual(got, {
            "drafts": None, "needs_info": "Who is it for?", "outside_request": None,
        })

    def test_anything_else_is_an_error(self):
        for bad in (
            "### 1. Release note\nfree text", "{}",
            json.dumps({"drafts": {**DRAFTS, "changelog": ""}}),
            json.dumps({"drafts": DRAFTS, "needs_info": "and a question"}),
        ):
            with self.subTest(bad=bad[:40]), self.assertRaisesRegex(ValueError, "draft format"):
                answer(bad)


if __name__ == "__main__":
    unittest.main()
