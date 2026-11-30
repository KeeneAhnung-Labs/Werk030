"""Weekly content-calendar draft crew (FBR-32)."""
from crewai import Agent, Crew, Task

_BACKSTORY = """
You are the Marketing agent for SoulTech. You create a weekly content-calendar draft in es-419
(Latin American Spanish). The draft covers 7 days with one content idea per day: platform
(LinkedIn / WhatsApp / email / blog), topic, angle, and a one-sentence copy hook.
Never publish. Always draft for human review.
Respect the brand voice in org settings — formal register (usted) unless otherwise stated.
"""


def run_content_calendar_crew(org_name: str, context: str = "") -> str:
    """Generate a weekly content-calendar draft for org_name."""
    agent = Agent(
        role="Marketing Agent",
        goal=f"Create a weekly content-calendar draft in es-419 for {org_name}",
        backstory=_BACKSTORY.strip(),
        llm="anthropic/claude-sonnet-4-6",
        verbose=False,
        allow_delegation=False,
    )
    extra = f"\n\nContexto adicional: {context}" if context else ""
    task = Task(
        description=(
            f"Crea un borrador de calendario de contenido para la semana próxima para {org_name}."
            f" Incluye 7 días con: plataforma, tema, ángulo y un gancho de copia.{extra}"
        ),
        expected_output=(
            "Tabla o lista con 7 entradas: Día | Plataforma | Tema | Ángulo | Gancho de copia. "
            "Todo en es-419. No publicar — solo borrador para revisión humana."
        ),
        agent=agent,
    )
    return Crew(agents=[agent], tasks=[task], verbose=False).kickoff()
