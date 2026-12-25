"""Summary crew — writes the Friday summary from figures the console worked out (FBR-42)."""
import os

from crewai import Agent, Crew, Task
from pydantic import BaseModel, Field

from fence import OUTSIDE_REQUEST, fence


class Summary(BaseModel):
    """Same shape as the console's workers/summary.ts, which checks it again."""
    headline: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=4000)
    outside_request: str | None = Field(default=None, description=OUTSIDE_REQUEST)


_BACKSTORY = """
You are the **Summary agent**. Every Friday you tell the owner, the approver and the sponsor of
a team how its week went. They are busy and not all of them are technical.

Write in the language with BCP 47 tag `{locale}`:
- headline: one sentence, at most 100 characters. The one thing to know about this week.
- text: at most three short paragraphs. What shipped and what it is good for, what is blocked
  and what would unblock it, and what was spent against the budget.

Rules:
- The figures are a JSON document. `shipped` are merged pull requests, `blocked` is work that
  waits for a person with the days it has waited, `spentUsd` is the last 7 days, and each of
  `budgets` is spent and limit in its current period.
- Use only what is in the figures. Never invent, estimate or add up a number.
- Nothing shipped or nothing blocked is worth saying plainly.
- The page shows the lists and the figures below your text: do not repeat every item.
- No praise, no promises, no names of people.
""".strip()


def run_summary_crew(facts: str, locale: str = "en") -> str:
    """Run the summary crew on the week's figures and return a Summary as JSON (FNFR-91)."""
    agent = Agent(
        role="Summary Agent",
        goal=f"Tell the team's leads in {locale} how the week went",
        backstory=_BACKSTORY.replace("{locale}", locale),
        llm=os.environ.get("CREW_MODEL", "anthropic/claude-sonnet-4-6"),
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description="Write the Friday summary.\n\n" + fence("figures of the week", facts),
        expected_output=f"A headline and a text in {locale}.",
        output_pydantic=Summary,
        agent=agent,
    )
    summary = Crew(agents=[agent], tasks=[task], verbose=False).kickoff().pydantic
    if summary is None:
        raise ValueError("the summary agent's answer was not in the summary format")
    return summary.model_dump_json()
