"""The summary crew's answer is a headline and a text, never anything else (FBR-42, FNFR-91)."""
import json
import os
import unittest
from unittest import mock

os.environ.update(OTEL_SDK_DISABLED="true", CREWAI_DISABLE_TELEMETRY="true")

from crewai import BaseLLM

from crews import summary


class Fixed(BaseLLM):
    """A model that always gives the same answer; the rest is the real crewAI."""
    answer: str = ""

    def call(self, *args, **kwargs):
        return self.answer


def answer(text):
    agent = summary.Agent
    with mock.patch.object(summary, "Agent", lambda **kw: agent(
        **{**kw, "llm": Fixed(model="fixed", answer=text)}
    )):
        return summary.run_summary_crew('{"shipped": []}')


class SummaryCrew(unittest.TestCase):
    def test_a_summary_comes_back_as_checked_json(self):
        want = {"headline": "A quiet week", "text": "Nothing shipped."}
        self.assertEqual(json.loads(answer(json.dumps(want))), {**want, "outside_request": None})

    def test_anything_else_is_an_error(self):
        for bad in ("A quiet week.", "{}", json.dumps({"headline": "h", "text": ""})):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, "summary format"):
                answer(bad)


if __name__ == "__main__":
    unittest.main()
