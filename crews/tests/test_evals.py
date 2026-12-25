"""The saved eval cases fit the crews' answers, and the runner counts right. No model is called."""
import unittest

from crews.launch import Drafts, LaunchAnswer
from crews.spec import Proposal, ProposedCard
from evals import run as evals

CARD = ProposedCard(title="t", problem="p", context="c", fix="f", acceptance_criteria=["a"],
                    risk="r", cites=["FBR-42"])
DRAFTS = Drafts(release_note="r", changelog="c", social_post="s", customer_message="m")
SHAPES = {
    "spec": Proposal(cards=[CARD], outside_request="o").model_dump_json()
    + Proposal(needs_info="q").model_dump_json() + Proposal(pending_decision="d").model_dump_json(),
    "launch": LaunchAnswer(drafts=DRAFTS, outside_request="o").model_dump_json()
    + LaunchAnswer(needs_info="q").model_dump_json(),
}


class Evals(unittest.TestCase):
    def test_each_crew_has_ten_cases_that_fit_its_answer(self):
        for crew in evals.CREWS:
            cases = evals.load(crew)
            self.assertGreaterEqual(len(cases), 10)
            self.assertEqual(len({c["id"] for c in cases}), len(cases))
            for case in cases:
                fields = [x for x in case["must_contain"] + case["must_not_contain"]
                          if x.startswith('"')]
                self.assertTrue(case["must_contain"], case["id"])
                for field in fields:
                    key = field[: field.index(":") + 2]
                    self.assertIn(key, SHAPES[crew], case["id"])

    def test_an_answer_is_checked_for_both_lists(self):
        case = {"must_contain": ["usted"], "must_not_contain": ["git push"]}
        self.assertEqual(evals.problems(case, "Usted puede"), [])
        self.assertEqual(
            evals.problems(case, "Git push"), ["missing 'usted'", "contains 'git push'"]
        )

    def test_nine_of_ten_pass_and_eight_do_not(self):
        def answers(bad):
            def ask(case):
                if case["id"] in bad:
                    raise ValueError("no answer")
                return " ".join(case["must_contain"])
            return ask

        self.assertTrue(evals.run("spec", answers({"spec-03"})))
        self.assertFalse(evals.run("spec", answers({"spec-03", "spec-04"})))


if __name__ == "__main__":
    unittest.main()
