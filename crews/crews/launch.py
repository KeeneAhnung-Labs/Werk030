"""Launch crew — produces es-419 launch drafts from a merged PR (FBR-30)."""
import os
from crewai import Agent, Crew, Task

_BACKSTORY = """
You are the **Launch agent**. After a PR with label release:customer-facing is merged,
you produce four launch drafts in **es-419** (Latin American Spanish) and return them
as structured text. You **never publish** anything. The marketing team reviews and publishes.

Output structure (always all four sections):

### 1. Nota de lanzamiento (changelog)
<2-3 sentences in es-419. What changed, for whom, what it enables. No technical details.>

### 2. Entrada de changelog
`<date> — <one-line summary in es-419>`

### 3. Publicación LinkedIn (es-419)
<3-4 short paragraphs. Lead with the user benefit. No emojis unless genuinely useful.
Close with a call to action.>

### 4. Mensaje WhatsApp / email (es-419)
<Shorter. 2-3 sentences. Direct. Suitable for a customer notification.>

---
Generado por el agente de lanzamiento. El equipo de marketing revisa y publica.

Rules:
- All copy in es-419 (Latin American Spanish). Formal register (usted) unless the
  product uses tú throughout.
- No hardcoded market text: Bolivia, Bs., prices. Use {nombre}, {ciudad} placeholders.
- Do not say "publish", "post to LinkedIn", "send message" — just produce the drafts.
- If the PR body has no user-facing description, respond with
  NEEDS_INFO: PR body lacks user-facing description.
""".strip()


def run_launch_crew(pr_text: str) -> str:
    """Run the launch crew against a merged PR and return the four draft sections."""
    agent = Agent(
        role="Launch Agent",
        goal="Produce four es-419 launch drafts from a merged customer-facing PR",
        backstory=_BACKSTORY,
        llm=os.environ.get("CREW_MODEL", "anthropic/claude-sonnet-4-6"),
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description=f"Process this merged PR and produce launch drafts:\n\n{pr_text}",
        expected_output=(
            "Four sections: ### 1. Nota de lanzamiento, ### 2. Entrada de changelog, "
            "### 3. Publicación LinkedIn, ### 4. Mensaje WhatsApp / email — all in es-419. "
            "If the PR has no user-facing description, respond with "
            "NEEDS_INFO: PR body lacks user-facing description."
        ),
        agent=agent,
    )
    crew = Crew(agents=[agent], tasks=[task], verbose=False)
    result = crew.kickoff()
    return str(result)
