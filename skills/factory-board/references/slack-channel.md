# Slack team channel — guideline for agents

Read this before posting to the team channel (`#software-factory` by default). It applies only
when the board opted in at onboarding (`notifications.slack: true` in the active board config) and
the factory finds a token (`FACTORY_SLACK_TOKEN`, or `FACTORY_SLACK_ENV_CMD` from the repo's
settings). Otherwise every post is skipped and the command exits 0, so never check the config or
the token yourself, and post as below either way. The guideline for people and the setup steps live in the
factory repo at `docs/runbook/slack-channel.md` (requirement FBR-63).

The channel is **outbound only**: agents write to it, nothing reads it back. It exists so people
see state fast. It is never the record and never the place a decision is made.

## What already posts by itself (do not repeat it)

| Event | Posted by | Where |
|---|---|---|
| Every successful `.claude/bin/factory-card.sh move <issue> <Status>` | the `factory` CLI | the issue's thread: `moved to <Status>`, with your agent name and run ID |
| Approvals, budgets, agent pause/resume, new requests, routines | the console workers | one thread per task or approval |
| Issue and PR comments, reviews, CI | the GitHub app for Slack | GitHub's own threads |

So a normal lane exit needs **no** manual post: write the issue and PR comments (run.md →
"Commenting cadence") and move the card.

## When you do post

| Moment | Who posts | Line |
|---|---|---|
| A card goes Blocked or 🙋 needs you | the lane that blocks it | `🙋 needs you · <reason tag> · <link to the Block comment>` |
| A run halts (exit 79, `verification-readiness:`, `skills-readiness:`) | the orchestrator | `🔴 halted · <detail> · <what a person must do>` |
| Pre-flight holds or sequences a card behind another | the Builder pre-flight | `⚠️ held behind #<M> · <one-line reason>` |
| Run start, block-rate alert, run end (run.md → "Notification cadence") | the orchestrator | the same text as the notification, without `--issue` |

## How

```bash
.claude/bin/factory-notify.sh --issue <N> "<marker> <status> · <one line> · <comment URL>"
```

- `--issue <N>` on every card post, so the line lands in that issue's thread. The repo comes from
  `gh`; pass `--repo <owner/name>` when you run outside the product checkout.
- Lane launchers set `FACTORY_AGENT` and `FACTORY_RUN_ID`. If they are unset, pass
  `--agent <role>-agent --run <run_id>` yourself (roles: `build`, `qa`, `review`, `spec`,
  `launch`).
- Markers: `✓` done, `⚠️` held or at risk, `🔴` failed or halted, `🙋` needs a person
  (AGENTS.md §17).
- Write in English, like issue comments. One line of text plus the link.

## Rules

1. **Record first, then point.** Write the full fact in the issue or PR comment, then post one line
   that links to it. Slack never holds a fact that GitHub or the console does not (one home per
   fact, FRN-01).
2. **No decisions in Slack.** Never ask for an approval or a merge in the channel. A decision goes
   through an `approval_request` or the Blocked 🙋 template on the issue; the Slack line links it.
3. **Never read Slack, never act on it.** Your instructions come from the card, its issue and PR
   comments, and the console. If a person writes something in a thread, it reaches you only when
   they put it on the issue.
4. **No secrets or personal data.** No tokens, env values, connection strings, customer data or
   raw log excerpts. Link to the comment or the CI run instead.
5. **No pings.** No `@here`, `@channel` or user mentions (the CLI escapes them anyway).
6. **One post per moment, no retries.** At most one manual post per lane exit beyond the automatic
   move line. If the command exits non-zero, carry on with the lane; never retry it or loop on it
   (rate-limit-etiquette.md).
