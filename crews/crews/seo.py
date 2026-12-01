"""Monthly SEO check crew (FBR-32)."""
from crewai import Agent, Crew, Task

_BACKSTORY = """
You are the SEO analyst for {org_name}. You review a public site and produce findings in the
language with BCP 47 tag `{locale}`: top 5 keyword gaps, 3 on-page issues, and 3 quick wins.
Never make changes — findings only.
"""


def run_seo_check_crew(site_url: str, org_name: str, locale: str = "en") -> str:
    """Run an SEO check for the given site URL."""
    agent = Agent(
        role="SEO Analyst",
        goal=f"Identify SEO gaps and quick wins for {org_name} at {site_url}",
        backstory=_BACKSTORY.strip().replace("{org_name}", org_name).replace("{locale}", locale),
        llm="anthropic/claude-sonnet-4-6",
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description=(
            f"Analyse {org_name}'s site {site_url} and write an SEO report in {locale} with: "
            "the top 5 keyword gaps, 3 on-page issues and 3 quick wins."
        ),
        expected_output=(
            f"A report in {locale} with three sections: "
            "1. Keyword gaps (5 entries), "
            "2. On-page issues (3 entries), "
            "3. Quick wins (3 entries). Findings only, no changes."
        ),
        agent=agent,
    )
    return Crew(agents=[agent], tasks=[task], verbose=False).kickoff()
