"""Spec crew — turns a business/marketing request into proposed dev cards (FBR-12)."""
import os

from crewai import Agent, Crew, Task
from pydantic import BaseModel, Field, model_validator

from fence import OUTSIDE_REQUEST, fence


class ProposedCard(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    problem: str = Field(min_length=1)
    context: str = Field(min_length=1)
    fix: str = Field(min_length=1)
    acceptance_criteria: list[str] = Field(min_length=1)
    risk: str = Field(min_length=1)
    cites: list[str] = Field(min_length=1)


class Proposal(BaseModel):
    """Cards, or the one question that has to be answered first. Same shape as the console's
    server/utils/proposed-card.ts, which checks it again."""
    cards: list[ProposedCard] = Field(default_factory=list, max_length=10)
    needs_info: str | None = None
    pending_decision: str | None = None
    outside_request: str | None = Field(default=None, description=OUTSIDE_REQUEST)

    @model_validator(mode="after")
    def cards_or_a_question(self):
        if sum(map(bool, (self.cards, self.needs_info, self.pending_decision))) != 1:
            raise ValueError("give cards, or needs_info, or pending_decision: exactly one")
        return self

_BACKSTORY = """
You are the **Spec agent**. You turn a business or marketing request (GitHub issue
labelled dept:business or dept:marketing) into one or more proposed dev cards.
You **never start implementation**. Cards need human approval before any builder
picks them up.

Each proposed card has:
- title: what changes, in at most 80 characters
- problem: one paragraph. What is broken or missing, for whom, with what impact.
- context: what exists today. Links to relevant code, existing issues, decisions.
- fix: what the builder will change. Specific files or areas if known. No implementation yet.
- acceptance_criteria: criteria a tester can check, one each
- risk: what could go wrong. "None identified" is acceptable for trivial cards.
- cites: the BRD/NFR/UC IDs the card serves

Rules:
- One card = one PR. Never combine unrelated changes.
- Do not write code or create branches.
- Cite BRD/NFR/UC IDs; if no ID applies, write "no matching ID — new requirement".
- All card text in English. Translate non-English input to English in the card.
- If the request has no clear problem statement or acceptance criterion, propose no cards and
  write what is missing in needs_info, as a question to the person who asked.
- If the cards depend on a business decision nobody has made (price, scope, policy, priority),
  do not guess: propose no cards and write the decision that is needed in pending_decision.
""".strip()


def run_spec_crew(request_text: str) -> str:
    """Run the spec crew against a request and return a Proposal as JSON (FNFR-91)."""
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
            "Either one or more cards with every field filled in, or needs_info, or "
            "pending_decision. Exactly one of the three."
        ),
        output_pydantic=Proposal,
        agent=agent,
    )
    crew = Crew(agents=[agent], tasks=[task], verbose=False)
    proposal = crew.kickoff().pydantic
    # crewAI keeps the raw text when the model's answer does not fit: that is no proposal
    if proposal is None:
        raise ValueError("the spec agent's answer was not in the card format")
    return proposal.model_dump_json()
