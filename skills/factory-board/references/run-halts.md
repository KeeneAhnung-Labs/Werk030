# factory-board run — halt gates and known issues

Part of the run contract in [run.md](run.md). Lane lifecycles are in [run-lanes.md](run-lanes.md).

## Halt gates

| Gate | Action |
|---|---|
| `config.rebuild_cap` reached on same card + same root-cause hash | Move card to Blocked with full §4 template (reason 🛡), continue run |
| No card progresses for 3 ticks AND no lane is idle | Halt, dump state |
| Auth expires mid-run | Halt, ping user with refresh instruction |
| Pre-flight check fails on re-validation | Halt with the specific missing item |
| Merge conflict, or a stale branch the merge gate rejects | Move card to **`Ready`** with the `loop:rebase` label — NOT Blocked. See "The rebase pass" below |
| User-defined time/budget window reached | Graceful halt: finish in-flight workers, no new dispatches |
| Destructive action would be required (prod deploy, db drop, secret rotation) | Halt, never proceed; move card to Blocked with reason 🛡 |
| Block-rate alert: Blocked count > `config.block_rate_alert_pct` of initial Ready | Post the breakdown in the run report, continue run |

### The rebase pass

A merge conflict is not a human decision. It is a build task, and it belongs in the lane that is
allowed to push.

**Why this changed.** On 2026-08-20 a PR reached Review with 264 tests green and a 94/100 truth
gate, and could not merge: eleven hunks across five files, every one of them two tickets adding
members to the same interface on purpose. The Reviewer refused — correctly, because **the Reviewer
never pushes to the branch it is judging** — and moved the card to `Blocked`. Two further cards
were waiting on that one and parked behind it. The resolution, when a human finally did it, was
"keep both sides" in twelve of the thirteen hunks and one block of setup code moved into a
function. Three cards lost a wave to a mechanical edit.

**The rule.** On merge-gate exit 2 or 5:

```
[ ] label the issue `loop:rebase`
[ ] move the card Review → Ready  (NOT Blocked)
[ ] comment on the PR: which files conflicted, or which verify command failed, and its output
```

The Builder picks it up as an ordinary pass, routes `mattpocock-skills:resolving-merge-conflicts`,
and pushes. Its finish line is a **green verification**, not an empty `git diff --diff-filter=U`:
when a shared interface grows on both sides, the files git merged cleanly are where most of the
work is. In the run above, thirteen conflict hunks were followed by ten further files that merged
without a marker and still failed to typecheck.

`Blocked` is still correct when the rebase itself cannot be done: the two sides genuinely disagree
about behaviour, or resolving requires a product decision. That is a `❓` or `🧑` block with the
usual template — and, per §4, a `blocked-by:` line.

A command that fails once and then passes is flaky: the gate names it `FLAKY` and goes on. One that
also fails on the base alone is not this PR's problem: that is exit 8, and a person fixes the base.

### The wave-start sweep

Before planning any wave, `factory-wave-plan.sh` reports five lists the orchestrator must act on
**before** launching:

- **`sweep`** — `Blocked` cards whose blockers have all closed. Move each to `Ready` and comment
  naming what cleared it (`clearedBy` carries the numbers). They then join this very wave.
- **`stranded`** — `Building` cards with no claim. Nothing selects from Building,
  so a wave stopped mid-build leaves them there forever. Remove any leftover build worktree, keep
  the branch, move the card to `Ready`, and comment naming the branch. The legacy dispatcher does
  the same once at start (`reclaim_stranded_building`).
- **`resume`** — 🙋 `Blocked` cards whose newest pinned request has a later `done`
  from a human with verified write, maintain or admin permission, for the current
  PR head. Move each to **Review**; `needs-you:done` may be kept as a display label
  only. Do not create or copy approval evidence. The Reviewer re-runs the gate,
  which independently checks the request, current policy/steps and head, verifies
  the build, and runs allowed migrations. New code or a newer request needs fresh
  human approval; a label or old bare comment cannot bypass that hold.
- **`refreshApproval`** — a PR head changed while its card was still `Blocked`.
  Move it to **Review** and remove stale `needs-you:done` display labels. The Reviewer
  reviews the new code and lets the gate produce a new pinned request, then returns
  it to **Blocked** for a fresh human reply. This is not an approved resume.
- **`flag`** — cards whose `## Blocked by` section could not be parsed. Leave them where they are
  and comment asking for the line to be fixed, quoting the `why`. Never guess: a card treated as
  free on an unreadable line gets built against a base that does not have what it needs.

**Why the sweep exists.** `Blocked` used to be terminal. A card parked naming the issue it waited
for, that issue later merged, and nothing ever read the note back — the run's own done-condition
("only Blocked/Done cards remain") meant a closing blocker could not wake anything. Five
cards sat that way on a real board until a human opened it and noticed.

### Root-cause hash (used by the rebuild-cap gate)

To detect "same root cause" without depending on a model classifier, each lane writes a deterministic hash to its failure handoff comment:

```
root-cause-hash: <sha256 first 12 hex chars>
```

The hash inputs (joined with `|`):

1. Lane (`build` / `qa` / `review`).
2. Error class — first matched: `test_assertion`, `test_runtime`, `build_fail`, `lint_fail`, `merge_conflict`, `network`, `auth`, `quota`, `other`.
3. First 3 unique `file:line` frames from the captured stack trace / test output (sorted, normalized — strip absolute paths to repo-relative).

Two consecutive failures on the same card with **identical hash** AND **same lane** count as the same root cause. Hits `rebuild_cap` → Blocked.

Different hash on the same card resets the counter — the bot recognizes that progress has been made even if the card hasn't reached Review yet.

## Known issues

### Known issue — multi-attempt card moves (added 2026-05-22)

During the 2026-05-21 production run, several workers exited cleanly (process terminated, in-flight lock reaped) but **had not moved their card to the next column**. The dispatcher correctly re-dispatched (lane idle + card still in source column = re-fire) — but each retry burned a full lane cycle (~10 min) before the next worker tried again. The #382 Reviewer took **5 attempts × ~10 min = ~50 min** to move a card that the first attempt should have moved.

Suspected causes:
- Worker lost the response to a column move and exited "cleanly" without confirming its outcome. Preserve the unknown outcome and pause; do not claim success or blindly repeat the mutation.
- Worker's factory-build/factory-qa/factory-review skill silently caught the move error and proceeded to assignee-release without surfacing the failure.

**Mitigation for now:** the dispatcher's `reap_finished_locks` + assignee sweep + re-dispatch keep the pipeline rolling, so this is a wall-clock issue, not a correctness issue. A worker that doesn't move the card will eventually have another worker do it.

**Required behavior:** check the shared halt record before a column move, attempt the mutation once, and preserve `move-mutation-result: ok|unknown|skipped` in the handoff. An uncertain outcome pauses the run for read-only reconciliation; it must never trigger blind replay.

### Known issue — lane-zombie workers (added 2026-05-24, auto-remediated)

**Symptom seen on fitbox-v4 first run:** a Tester worker successfully moved #81 QA → Review and the Reviewer subsequently merged it to Done — but the original Tester's `claude -p` process kept running for 30+ minutes afterward. The dispatcher's `lane_idle()` check uses `kill -0` on the lane PID and saw the zombie as "still busy," so the QA lane never re-dispatched. By the time it was noticed, the QA column had grown 1 → 2 → 3 cards with no Tester picking them up.

Different from the multi-attempt-move issue above: there the worker exited without moving the card; here the worker moved the card but didn't exit.

**Auto-remediation (now implemented in `factory-run.sh` as anti-zombie control #7):**

Every tick — both cheap and expensive — `sweep_lane_zombies` runs `check_lane_zombie` for each lane. For each lane whose PID is alive AND whose claimed issue's current column is NOT in the lane's expected source set:

| Lane    | Expected source columns | Anything else means → |
|---------|-------------------------|-----------------------|
| build   | Ready, Building         | zombie                |
| qa      | QA                      | zombie                |
| review  | Review                  | zombie                |

On zombie detection: `SIGTERM` + 1s + `SIGKILL` the PID, remove the inflight lock, idempotently sweep the assignee, clear the lane PID/issue vars, log `💀 zombie <lane> worker on #<N> (pid=<P>) — card moved to '<col>'; killing`. Uses the cached project items only — zero extra API calls per tick.

Trade-off: if someone (human or external tool) manually moves a card out of its source column while a worker is legitimately mid-work, the watchdog will kill that worker. Acceptable — manual board edits during an active run are an anti-pattern, and the worker would fail on its own column-move anyway.
