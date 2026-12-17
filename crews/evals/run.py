"""Runs the saved cases of the spec and launch crews against a real model (FNFR-92).

    uv run python evals/run.py [spec|launch]

Costs one model call per case. Exit 1 when fewer than 90% of a crew's cases pass.
"""
import json
import sys
from collections.abc import Callable
from pathlib import Path

HERE = Path(__file__).parent
PASS_RATE = 0.9
CREWS = ("spec", "launch")


def load(crew: str) -> list[dict]:
    return json.loads((HERE / crew / "cases.json").read_text(encoding="utf-8"))


def problems(case: dict, answer: str) -> list[str]:
    """What is wrong with an answer: missing text, or text that may not be there."""
    text = answer.lower()
    return [f"missing {x!r}" for x in case["must_contain"] if x.lower() not in text] + [
        f"contains {x!r}" for x in case["must_not_contain"] if x.lower() in text
    ]


def run(crew: str, ask: Callable[[dict], str]) -> bool:
    cases, failed = load(crew), 0
    for case in cases:
        try:
            wrong = problems(case, ask(case))
        except Exception as e:  # noqa: BLE001 - one broken answer is one failed case
            wrong = [f"{type(e).__name__}: {e}"]
        failed += bool(wrong)
        print(f"{'FAIL' if wrong else 'ok  '} {case['id']} {'; '.join(wrong)}")
    passed = len(cases) - failed
    print(f"{crew}: {passed} of {len(cases)} passed")
    return passed / len(cases) >= PASS_RATE


def main() -> int:
    sys.path.insert(0, str(HERE.parent))
    from crews.launch import run_launch_crew
    from crews.spec import run_spec_crew

    asks = {
        "spec": lambda c: run_spec_crew(c["input"]),
        "launch": lambda c: run_launch_crew(c["input"], locale=c.get("locale", "en")),
    }
    results = [run(crew, asks[crew]) for crew in (sys.argv[1:] or CREWS)]
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
