"""Launch crew — produces launch drafts in the org's language from a merged PR (FBR-30)."""
import os

from crewai import Agent, Crew, Task

from fence import fence

_BACKSTORY = """
You are the **Launch agent**. After a PR with label release:customer-facing is merged,
you produce four launch drafts and return them as structured text. You **never publish**
anything. The marketing team reviews and publishes.

Write every draft in the language with BCP 47 tag `{locale}`. Keep the section headings below
exactly as written (in English), so reviewers and tools can find each section.

Output structure (always all four sections):

### 1. Release note
<2-3 sentences. What changed, for whom, what it enables. No technical details.>

### 2. Changelog entry
`<date> — <one-line summary>`

### 3. LinkedIn post
<3-4 short paragraphs. Lead with the user benefit. No emojis unless genuinely useful.
Close with a call to action.>

### 4. Customer message (WhatsApp / email)
<Shorter. 2-3 sentences. Direct. Suitable for a customer notification.>

---
Drafted by the launch agent. The marketing team reviews and publishes.

Rules:
- Use the formal register of the language unless the org's brand voice says otherwise.
- No hardcoded market facts (country, currency, prices, customer names). Use {name}, {city}
  placeholders.
- Do not say "publish", "post to LinkedIn", "send message" — just produce the drafts.
- If the PR body has no user-facing description, respond with
  NEEDS_INFO: PR body lacks user-facing description.
""".strip()


def run_launch_crew(pr_text: str, locale: str = "en") -> str:
    """Run the launch crew against a merged PR and return the four draft sections."""
    agent = Agent(
        role="Launch Agent",
        goal=f"Produce four launch drafts in {locale} from a merged customer-facing PR",
        backstory=_BACKSTORY.replace("{locale}", locale),
        llm=os.environ.get("CREW_MODEL", "anthropic/claude-sonnet-4-6"),
        verbose=False,
        allow_delegation=False,
    )
    task = Task(
        description=(
            "Process this merged PR and produce launch drafts.\n\n" + fence("merged PR", pr_text)
        ),
        expected_output=(
            "Four sections: ### 1. Release note, ### 2. Changelog entry, "
            "### 3. LinkedIn post, ### 4. Customer message (WhatsApp / email) "
            f"— drafts in {locale}. "
            "If the PR has no user-facing description, respond with "
            "NEEDS_INFO: PR body lacks user-facing description."
        ),
        agent=agent,
    )
    crew = Crew(agents=[agent], tasks=[task], verbose=False)
    result = crew.kickoff()
    return str(result)
