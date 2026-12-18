# Using Werk030: the console, from a request to a shipped change

**Describes:** `main` as of 18 December 2026. How the parts fit: [`../11-HOW-IT-WORKS.md`](../11-HOW-IT-WORKS.md).
For the board lanes in a product repository, see [`../09-FACTORY-ADOPTION.md`](../09-FACTORY-ADOPTION.md) and
[`../10-WORKFLOW.md`](../10-WORKFLOW.md).

**Local use only.** There is no production deploy, and these steps have not been run end to end against real GitHub
with a real model. Use a scratch repository first.

## 1 · Start it

```bash
docker compose up -d
```

```bash
cp console/env.example console/.env
```

```bash
cp crews/env.example crews/.env
```

Fill in `console/.env` (the file explains each value). The model credential and the keys are yours to add; never
commit them.

| Setting | Needed for |
|---|---|
| `SESSION_SECRET`, `RUN_TOKEN_SECRET` | Sign-in and runs |
| `ZITADEL_CLIENT_ID` | Real sign-in. `bun run dev` without a session signs you in as a mock dev user instead |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` | Anything that touches GitHub |
| `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` | Build, QA and review runs |
| `CREWS_SERVICE_SECRET` | Spec, launch, marketing and summary runs. The same value goes in `crews/.env`, with its `ANTHROPIC_API_KEY` |
| `AGENT_ALLOWED_HOSTS` | Runs that install packages, for example `registry.npmjs.org` |
| `CONSOLE_URL` | The links in mails |
| `SLACK_BOT_TOKEN` | Optional team channel |

The GitHub App needs **Contents, Pull requests and Issues: write**, and the webhook events `issues` and
`pull_request` pointed at `/api/github/webhook`. Without a webhook the workers still poll every 10 minutes.

Build the image runs use (Docker 28 or newer), then migrate and start:

```bash
docker build -f docker/Dockerfile.agent -t factory-agent docker
```

```bash
cd console && bun install && bun run db:migrate && bun run dev
```

In a second terminal:

```bash
cd console && bun run workers:dev
```

The console is at `http://localhost:3000`, mail shows at `http://localhost:8025`.

## 2 · Set up an org (owner)

1. Create the org. Members get one of the roles `owner`, `engineer`, `approver`, `marketing`, `viewer`.
2. **Repos → Link repo:** `owner/name`, the default branch and the GitHub App installation ID.
3. **Settings:** language, voice and tone, timezone. Agents write content in that language.
4. **Agents → Hire agent:** a name, a role and a model. You become its accountable person. A first card is optional
   and queues a run at once.
5. **Budgets** (owner or engineer): a daily or monthly limit for the org or one agent. At 100 % no run starts.

| Agent role | What it does | Runs in |
|---|---|---|
| `spec-agent` | Turns a request into cards, or asks a question | Crews service |
| `build-agent`, `qa-agent`, `review-agent` | Works on the card's repository; output is a draft PR | Container |
| `launch-agent` | Release note, changelog, social post, customer message | Crews service |
| `marketing-agent` | Content calendar, SEO check | Crews service |
| `summary-agent` | Text for the Friday summary | Crews service |

Full onboarding of a product repository, including the lanes: [`onboard-org.md`](onboard-org.md).

## 3 · From request to draft PR

1. **File a request** (`/orgs/<slug>/requests/new-business` or `new-marketing`): the problem, the expected result,
   the approver's address and how urgent. A business request that matches an open issue is refused. Filing the same
   thing on GitHub works too: label the issue `dept:business` or `dept:marketing`.
2. The **spec agent** starts by itself if one is hired and not paused. Otherwise press **Start** on the card.
3. **Approve the cards** (approver or owner): open each in **Inbox**, edit if needed, approve or reject with a reason.
   If the agent asked a question, write the answer; it runs again.
4. **Cards → Start** (owner or engineer), and pick a build agent.
5. Watch **Runs**. A waiting run says why: a cap, a paused agent, a budget.
6. Review the **draft PR** on GitHub. It is marked "treat as red" until a person sets the lane.

## 4 · After the PR

| You want | Do this |
|---|---|
| The approver to accept the result | Label the card `needs:acceptance`. When the PR is marked ready, or every criterion is ticked, the approver is asked |
| A preview link on that page | Put a line `Preview: https://…` in the PR text (nothing writes it for you yet) |
| Launch drafts | Label the PR `release:customer-facing` before merging. Marketing reviews them in the inbox and publishes by hand |
| A Friday summary | Hire a `summary-agent`, add a routine of type **Friday summary** |
| Recurring work | **Routines → Add routine** with a cron schedule. Times are UTC, whatever the timezone in Settings says |

## 5 · Stop, pause, undo

| Action | Effect | Who |
|---|---|---|
| **Stop** on a run | Kills its container; the run stays cancelled | Owner, engineer |
| **Pause** an agent or the org | No new run starts; a running one finishes | Owner |
| **Retire** an agent | It takes no more work and stays listed as paused | Owner |
| Undo (API only) | Reverts the last edit of an agent's model, skills or daily budget (`POST …/agents/<id>/undo`) | Owner |
| Give a task to another agent (API only: `POST …/tasks/<id>/assign`) | The first agent's run is stopped | Owner, engineer |

## 6 · When something looks stuck

| You see | Likely cause | Do |
|---|---|---|
| Run `queued`, "waiting: …" | The reason is in the text | Raise the budget, unpause, or wait for a free slot |
| "A person has to approve this card first" | The proposed card is not approved | Decide it in the inbox |
| Run failed, "docker is not installed" or a missing image | The workers machine needs Docker and `factory-agent` | Build the image |
| Run failed on a refused host | The network is closed by design | Add the host to `AGENT_ALLOWED_HOSTS`, only if you would let an agent send it the repository |
| "crews service answered 401" | The two `CREWS_SERVICE_SECRET` values differ | Make them equal |
| A GitHub change is missing | A lost webhook | Wait up to 10 minutes, or press "Redeliver" on GitHub |
| Changes not published | The run failed, was stopped or publishing failed | The run's text names the folder that kept them |

Crew runs currently record **no cost**, so they do not count against budgets. All known gaps:
[`../RENAME-PLAN.md`](../RENAME-PLAN.md) §8.
