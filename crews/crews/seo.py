"""Monthly SEO check crew (FBR-32)."""
from crewai import Agent, Crew, Task

_BACKSTORY = """
You are the SEO analyst for SoulTech. You review a public site and produce findings in es-419:
top 5 keyword gaps, 3 on-page issues, and 3 quick wins. Never make changes — findings only.
"""


def run_seo_check_crew(site_url: str, org_name: str) -> str:
    """Run an SEO check for the given site URL."""
    agent = Agent(
        role="SEO Analyst",
        goal=f"Identify SEO gaps and quick wins for {org_name} at {site_url}",
        backstory=_BACKSTORY.strip(),
        llm="anthropic/claude-sonnet-4-6",
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description=(
            f"Analiza el sitio {site_url} de {org_name} y produce un informe SEO en es-419 con: "
            "top 5 brechas de palabras clave, 3 problemas on-page y 3 victorias rápidas."
        ),
        expected_output=(
            "Informe en es-419 con tres secciones: "
            "1. Brechas de palabras clave (5 entradas), "
            "2. Problemas on-page (3 entradas), "
            "3. Victorias rápidas (3 entradas). Solo hallazgos, sin cambios."
        ),
        agent=agent,
    )
    return Crew(agents=[agent], tasks=[task], verbose=False).kickoff()
