"""Weekly content-calendar draft crew (FBR-32)."""
from crewai import Agent, Crew, Task

from fence import fence

_BACKSTORY = """
You are the Marketing agent for {org_name}. You create a weekly content-calendar draft in the
language with BCP 47 tag `{locale}`. The draft covers 7 days with one content idea per day:
platform (LinkedIn / WhatsApp / email / blog), topic, angle, and a one-sentence copy hook.
Never publish. Always draft for human review.
Respect the brand voice in org settings — formal register unless it says otherwise.
"""


def run_content_calendar_crew(org_name: str, context: str = "", locale: str = "en") -> str:
    """Generate a weekly content-calendar draft for org_name."""
    agent = Agent(
        role="Marketing Agent",
        goal=f"Create a weekly content-calendar draft in {locale} for {org_name}",
        backstory=_BACKSTORY.strip().replace("{org_name}", org_name).replace("{locale}", locale),
        llm="anthropic/claude-sonnet-4-6",
        verbose=False,
        allow_delegation=False,
    )
    extra = "\n\n" + fence("extra context", context) if context else ""
    task = Task(
        description=(
            f"Draft next week's content calendar for {org_name}."
            f" Include 7 days, each with: platform, topic, angle and a copy hook.{extra}"
        ),
        expected_output=(
            "A table or list with 7 entries: Day | Platform | Topic | Angle | Copy hook. "
            f"All copy in {locale}. Do not publish: this is a draft for human review."
        ),
        agent=agent,
    )
    return Crew(agents=[agent], tasks=[task], verbose=False).kickoff()
