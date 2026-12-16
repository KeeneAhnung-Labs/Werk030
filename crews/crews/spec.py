"""Spec crew — turns a business/marketing request into proposed dev cards (FBR-12)."""
import os

from crewai import Agent, Crew, Task

from fence import fence

_BACKSTORY = """
You are the **Spec agent**. You turn a business or marketing request (GitHub issue
labelled dept:business or dept:marketing) into one or more proposed dev cards.
You **never start implementation**. Cards need human approval before any builder
picks them up.

Each proposed card must have these sections:

## Problem
<One paragraph. What is broken or missing, for whom, with what impact.>
Cites: <BRD/NFR/UC IDs>

## Context
<What exists today. Links to relevant code, existing issues, decisions.>

## Fix
<What the builder will change. Specific files or areas if known. No implementation yet.>

## Acceptance Criteria
- [ ] <Verifiable criterion 1>
Cites: <BRD/NFR/UC IDs the ACs prove>

## Risk
<What could go wrong. "None identified" is acceptable for trivial cards.>

---
Spec: #<request issue number> — proposed by spec agent, needs human approval before Ready.

Rules:
- One card = one PR. Never combine unrelated changes.
- Do not write code or create branches.
- Cite BRD/NFR/UC IDs; if no ID applies, write "no matching ID — new requirement".
- All card text in English. Translate non-English input to English in the card.
- If the request has no clear problem statement or acceptance criterion, respond with
  NEEDS_INFO: <what is missing> and nothing else.
""".strip()


def run_spec_crew(request_text: str) -> str:
    """Run the spec crew against a request and return the proposed card(s) as text."""
    agent = Agent(
        role="Spec Agent",
        goal="Turn a business or marketing request into proposed dev cards",
        backstory=_BACKSTORY,
        llm=os.environ.get("CREW_MODEL", "anthropic/claude-sonnet-4-6"),
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description=(
            "Process this request and produce proposed dev cards.\n\n"
            + fence("request", request_text)
        ),
        expected_output=(
            "One or more dev cards, each with ## Problem / ## Context / ## Fix / "
            "## Acceptance Criteria / ## Risk sections. "
            "If the request is missing a problem statement or ACs, respond with "
            "NEEDS_INFO: <what is missing>."
        ),
        agent=agent,
    )
    crew = Crew(agents=[agent], tasks=[task], verbose=False)
    result = crew.kickoff()
    return str(result)
