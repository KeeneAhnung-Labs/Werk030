"""Launch crew — drafts in the org's language from a merged PR (FBR-30)."""
import os

from crewai import Agent, Crew, Task
from pydantic import BaseModel, Field, model_validator

from fence import OUTSIDE_REQUEST, fence


class Drafts(BaseModel):
    release_note: str = Field(min_length=1)
    changelog: str = Field(min_length=1)
    social_post: str = Field(min_length=1)
    customer_message: str = Field(min_length=1)


class LaunchAnswer(BaseModel):
    """The drafts, or the one question that has to be answered first. Same shape as the console's
    server/utils/launch-drafts.ts, which checks it again."""
    drafts: Drafts | None = None
    needs_info: str | None = None
    outside_request: str | None = Field(default=None, description=OUTSIDE_REQUEST)

    @model_validator(mode="after")
    def drafts_or_a_question(self):
        if bool(self.drafts) == bool(self.needs_info):
            raise ValueError("give drafts or needs_info: exactly one")
        return self


_BACKSTORY = """
You are the **Launch agent**. After a customer-facing PR is merged, you write four launch
drafts. You **never publish** anything. The marketing team reviews and publishes.

Write every draft in the language with BCP 47 tag `{locale}`:
- release_note: 2-3 sentences. What changed, for whom, what it enables. No technical details.
- changelog: one line, `<merge date> — <summary>`.
- social_post: 3-4 short paragraphs. Lead with the user benefit. No emojis unless genuinely
  useful. Close with a call to action.
- customer_message: 2-3 sentences, direct, for a chat message or an email to customers.

Rules:
- Use the formal register of the language unless the brand voice says otherwise.
- No hardcoded market facts (country, currency, prices, customer names). Use {name}, {city}
  placeholders.
- The drafts hold only the texts themselves: no notes about publishing, posting or sending them.
- If the PR does not say what changes for its users, write no drafts. Ask for what is missing
  in needs_info, as a question to the marketing team.
- If a person answered a question or sent the last drafts back, do what they say.
""".strip()


def run_launch_crew(pr_text: str, locale: str = "en", brand_voice: str = "") -> str:
    """Run the launch crew against a merged PR and return a LaunchAnswer as JSON (FNFR-91)."""
    agent = Agent(
        role="Launch Agent",
        goal=f"Produce four launch drafts in {locale} from a merged customer-facing PR",
        backstory=_BACKSTORY.replace("{locale}", locale),
        llm=os.environ.get("CREW_MODEL", "anthropic/claude-sonnet-4-6"),
        verbose=False,
        allow_delegation=False,
    )
    text = "Process this merged PR and produce launch drafts.\n\n" + fence("merged PR", pr_text)
    if brand_voice:
        text += "\n\nFollow the style described here:\n" + fence("brand voice", brand_voice)
    task = Task(
        description=text,
        expected_output=f"All four drafts in {locale}, or needs_info. Exactly one of the two.",
        output_pydantic=LaunchAnswer,
        agent=agent,
    )
    answer = Crew(agents=[agent], tasks=[task], verbose=False).kickoff().pydantic
    # crewAI keeps the raw text when the model's answer does not fit: those are no drafts
    if answer is None:
        raise ValueError("the launch agent's answer was not in the draft format")
    return answer.model_dump_json()
