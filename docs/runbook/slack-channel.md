# Slack team channel (`#software-factory`)

> **For agents:** the rules for posting are in
> [`skills/factory-board/references/slack-channel.md`](../../skills/factory-board/references/slack-channel.md).
> Use this runbook for setup. Steps marked ⚠️ need the factory owner (a new vendor and new secrets).

Requirement: **FBR-63** (`docs/01-BRD.md`). Architecture: `docs/06-ARCHITECTURE.md` → "Slack team
channel".

---

## What it does

People and agents follow the factory's state in one Slack channel, with one thread per issue, task
or approval. Everything flows **out** to Slack. Nothing is read back, so a Slack message can never
approve, merge or instruct an agent. Decisions stay in the console and on GitHub, where they are
attributed and audited.

| Source | What it posts | Thread |
|---|---|---|
| Console workers (`console/workers/slack.ts`, every 15 s) | Every new activity row: who (person or agent), what, a link to the console page | one per task, approval or other target |
| Every successful `factory card move` | `moved to <Status>`, with the lane agent and run ID | one per GitHub issue |
| `factory notify` (agents and people) | A one-line status: Blocked, halted, held, run start and end | one per GitHub issue, or top level |
| GitHub app for Slack | Issues, PRs, reviews, comments, CI | GitHub's own |

An example thread for one issue:

```text
🤖 build-agent · acme/shop#42 · run shop-6750 — moved to QA
🤖 qa-agent · acme/shop#42 · run shop-6751 — moved to Review
🤖 review-agent · acme/shop#42 · run shop-6752 — 🙋 needs you · 💳 money path · <Block comment>
```

**Expected duration:** 20 minutes.

---

## Setup

### S1 — ⚠️ Create the Slack app (factory owner)

1. At api.slack.com/apps, create an app "from scratch" in the team's workspace and name it after
   the factory (for example `werk030-bot`).
2. **OAuth & Permissions → Bot Token Scopes:** `chat:write` and `channels:history`. For a private
   channel, add `groups:history` instead of `channels:history`.
3. Install it to the workspace and copy the **Bot User OAuth Token** (`xoxb-…`) into Infisical or
   your secrets store. Never into git (AGENTS.md rule 11).
4. Approve the Slack row in `docs/08-TECHNOLOGY-REGISTER.md` (it says "pending owner approval").

### S2 — Create the channel and invite the bot

Create `#software-factory`, run `/invite @werk030-bot` in it, and copy the **channel ID** from
*channel name → About* (it starts with `C`). Lane posts need the ID to find an issue's thread; with
a `#name`, every post starts a new thread.

### S3 — Console workers

In `console/.env` (or Infisical):

```bash
SLACK_BOT_TOKEN=xoxb-...
SLACK_CHANNEL=C0123ABCDEF                  # default for every org
CONSOLE_URL=https://factory.example.com    # base for "open in console" links
```

Run the migration once (`0009_slack_threads.sql`), then restart the workers:

```bash
cd console && bun run db:migrate && bun run workers:dev
```

An org can post to its own channel instead (`settings.slackChannel`):

```bash
curl -X PATCH "$CONSOLE_URL/api/orgs/<slug>/settings" -H 'Content-Type: application/json' \
  -b "<session cookie>" -d '{"slackChannel":"C0456GHIJKL"}'
```

**Verify:** do something that writes activity (pause and resume an agent in the console). The line
appears within 15 seconds.

### S4 — Lane hosts (where `factory-board run` runs)

Lane posts are opt-in per adopted repo. Answer **Yes** to "Post board moves to a Slack team
channel?" in `/factory-board onboard` (step 6), or set it in the repo's board config,
`.claude/factory-board/configs/<slug>.json`:

```json
{ "notifications": { "slack": true } }
```

With `false` or no key, `factory` posts nothing for that repo, even when a token is in the
environment. So a machine with a token posts only for the repos that opted in.

Keep `FACTORY_SLACK_TOKEN` and `FACTORY_SLACK_CHANNEL` in your secrets store (for example an
Infisical project), and point the factory at it in the product repo's `.claude/settings.json`:

```json
{ "env": { "FACTORY_SLACK_ENV_CMD": "infisical export --env=dev --projectId=<project-id> --format=dotenv --silent" } }
```

`factory` runs that command only when the token or the channel is not already in the environment,
and reads only those two keys from its `KEY=value` lines. So every session posts, including desktop
app sessions and worktree lanes that no secrets wrapper started, and no file holds the token. Each
board move then makes one extra call to the secrets store. Exporting both variables in the shell
that starts the run works too, and wins over the command:

```bash
export FACTORY_SLACK_TOKEN=xoxb-...
export FACTORY_SLACK_CHANNEL=C0123ABCDEF
```

**Verify:**

```bash
.claude/bin/factory-notify.sh --dry-run --issue 1 "✓ setup check"   # prints the payload, sends nothing
.claude/bin/factory-notify.sh --issue 1 "✓ setup check"             # posts to the issue #1 thread
```

`curl` must be installed; the CLI uses it and passes the token on stdin, never on the command line.

### S5 — GitHub events

In the channel, with the GitHub app for Slack installed:

```text
/github subscribe <owner>/<repo> issues pulls reviews comments
```

Repeat for every adopted product repo.

---

## Guideline for people

**Use the channel to see state and talk about it. Make the decision where it is recorded.**

| You want to… | Do this | Not this |
|---|---|---|
| Know what the factory is doing | Read the channel; follow the threads of the issues you own | Ask an agent in Slack: it can't read the channel |
| Approve a spec, a merge, a budget or launch drafts | Open the "open in console" link and decide in the console inbox | Reply "approved" or react ✅ in Slack: nothing records it |
| Give an agent an instruction or answer its 🙋 | Comment on the GitHub issue, or comment `done` on the Block comment, as the Block template says | Reply in the Slack thread: the agent never sees it |
| Discuss a trade-off with other people | Reply **in the thread** of that issue or task | Start a new top-level message; it loses the link to the issue |
| Settle a cross-card decision | Discuss in the thread, then write the outcome as a comment on each affected issue (or an FADR in `docs/03-DELIVERY-PLAN.md` if it is architecture), and link it back in the thread | Leave the decision only in Slack |
| Share evidence | Link the CI run, PR or console page | Paste logs, tokens, env values or customer data |

More rules of thumb:

- **The thread is a conversation, not the record.** If it matters next week, it belongs on the
  issue, the PR or in the console.
- **A post names who acted.** `(agent)` or `🤖 <role>-agent` is an agent; a plain name is a person.
  The accountable person for an agent is on its console page.
- **Mute what you don't own.** Follow your issues' threads instead of the whole channel; the
  `🙋 needs you` lines are the ones that wait on a person.
- **Posting by hand is fine.** `factory notify --issue <N> "<text>"` posts as the bot with your
  name as `--agent`. Use it for a status other people should see, not for decisions.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Nothing posts from the console | `SLACK_BOT_TOKEN` unset, or the workers were not restarted | Set it, restart `bun run workers:dev` |
| Workers log `[slack] … not posted: not_in_channel` | The bot is not in the channel | `/invite @werk030-bot` |
| Workers log `channel_not_found` | Wrong channel, or a private channel without `groups:history` | Use the channel ID; check the scopes |
| Every lane post starts a new thread | `FACTORY_SLACK_CHANNEL` is a `#name`, or `channels:history` is missing | Use the channel ID; add the scope and reinstall the app |
| `factory notify` prints `Slack is off for this board` | The active board config has no `notifications.slack: true` | Set it (S4), or re-run onboard and answer Yes |
| `factory notify` prints `no FACTORY_SLACK_TOKEN (env or FACTORY_SLACK_ENV_CMD), skipping` | The session has no token and no working `FACTORY_SLACK_ENV_CMD` (not logged in to the secrets store, wrong project ID) | S4; run the command by hand to see its error |
| Board moves post nothing, `factory notify` works in a terminal | The lanes run in sessions without the token (desktop app, worktrees) | Set `FACTORY_SLACK_ENV_CMD` (S4) |
| A repo posts though nobody chose Slack for it | Its board config says `"slack": true` | Set it to `false`; the token alone never posts |
| `factory notify` prints `could not reach Slack` | No network or no `curl` | Check the host; the lane carries on regardless |
| Posts say `factory` instead of the lane | `FACTORY_AGENT` was not set for that call | Expected for hand-run moves; lanes set it |

## Known limits

- The console cursor lives in memory: activity written while the workers are down is not posted.
  The `activity` table is still the record.
- With a token set, each board move makes up to two Slack calls (10 s timeout each).
- Claude lanes in a wave have no `FACTORY_RUN_ID`, so their move lines show no run ID.
- Inbound use (approving from Slack, agents reading threads) is out of scope (`docs/01-BRD.md` §6).
