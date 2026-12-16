# Harness audit: pi orchestrator → subagent setup

I changed no files. The diff at the end is a proposal only.

> **Superseded in part (3.0.0, 2026-12-16):** the `allthings` / `allthings-dev` server and every
> remote machine are no longer used. Everything runs on one machine, so findings and hunks that run
> commands over `ssh allthings-dev` no longer apply as written.

## Scope, targets, assumptions

- **Project root:** `/Users/charles/Code/pi-rex-workers`. The audit covers `shared/` and `personal/` only. I did not read or search `README.md`, `PLAN.md`, `tests/`, the root `package.json` or `el/` (`el/` was excluded by you). That means callers, tests and docs in those places were not checked.
- **Not audited:**
  - `~/.pi/agent/extensions` is a symlink to `/Users/charles/.agents/pi/extensions`. The procedure does not follow symlinked scope paths. Re-run with the real path to audit it.
- **Partly read:** `~/.pi/agent/settings.json`. Fixed line: "Env, credential and key files, coding agents' settings files and MCP server entries were not audited, and any search match in them was discarded, so check any setting or model ID kept only there." The one exception: you named this file, so I read it with `jq`, limited to:
  - top-level key names;
  - `subagents.agentOverrides`;
  - the field names (not the values) of `subagents.machines`;
  - `defaultModel`, `defaultProvider`, `defaultThinkingLevel`;
  - `packages`, `extensions`, `enabledModels`.

  The file is not in git, so its provenance is "unknown - lookup skipped".
- **Outside scope and not read:**
  - the pi-subagents agent `.md` files and extension code (the `subagent` tool description, async wake-up, concurrency);
  - `pi-claude-bridge`, which maps pi `thinking` levels to API `effort` and controls cache TTL and how history is built;
  - pi's compaction code;
  - the orchestrator folders;
  - pi session logs and transcripts.

  I used your measured numbers (about 230k cached tokens per turn, about 110 turns per session, 388 spawns over 80 sessions) as log evidence. I read no transcripts.
- **Targets:**
  - Claude Fable 5.2 for the orchestrator surface (`AGENTS.md`, `fan-out.js`, `close-child-tabs`, `workers.ts`).
  - Claude Opus 5.5 for worker and reviewer.
  - The scout is pinned to `claude-sonnet-5`, so it is audited against that model, flag only.
- **Other provider:** `enabledModels` includes `antigravity/gemini-*`. Only Claude routes were audited.
- **Git:** 2.50.1. All safety checks passed. The `## How work gets done` sections in both `AGENTS.md` files, `fan-out.js` and `close-child-tabs` are **uncommitted**. They are newer than every commit (the last is c23ef37, 2026-12-03) and nothing records why any of their rules exist.
- **Prompt wording:** the prompt text is covered by `prompt-audit`. Here I touch `AGENTS.md` lines only where they act as harness settings: the delegation policy, the review stage, the tool mandate and the spawn caps.
- **Checklist items outside scope:** two Claude Fable 5.2 [BLOCKS] items fall on whatever builds `messages` (pi or the bridge), which is outside scope:
  - the history-editing 400 now applies to every account;
  - `prefix_mismatch_behavior` must be chosen.

  If pi's compaction keeps recent turns and splices in a summary, that counts as a history edit. Check it there.

## Highest-impact findings

1. **Every change costs 2–4 fresh children, and each one wakes the orchestrator.** Four rules stack up:
   - a standing order to delegate all project work;
   - "one step per child" (scout, then worker, then reviewer);
   - a fresh reviewer after every worker;
   - a whole worker spawned just to run `git worktree add`.

   Each child starts cold and re-reads the project. Each one also produces at least one extra orchestrator turn, which re-reads about 230k cached tokens with Fable thinking at `high`. The Fable 5.2 section says the model delegates readily when prompts invite it. About 4.9 spawns per session fits this chain. That fit is an inference, not something I measured.
2. **Effort settings look inverted and are unmeasured:**
   - Orchestrator: Fable 5.2 at `high`. At that level it thinks before almost every reply, and most orchestrator turns are short dispatch or acknowledgement turns.
   - Worker: Opus 5.5 at `low`, below that model's suggested starting point of `medium`. Lower effort stops early more often, which means more relaunches.
   - Reviewer: Opus 5.5 at `high`.
3. **The orchestrator's context stays large and unmeasured.** It averages about 230k per turn, which is above the API's 150K default compaction trigger. Every session also loads nine packages' tools, and `fan-out.js` puts each child's full reply into the orchestrator's context.

## Counts by group

| Group | Count |
|---|---|
| H1: guards the target no longer needs | 3 |
| H2: per-model settings | 2 |
| H3: mechanics that break on newer models | 4 |
| H4: model-independent problems | 3 |
| Group 4 (request config and architecture) | 4 |
| Worth adding: elapsed time | 1 |
| Other | 1 |

## Inventory (one line per component)

1. Orchestrator prompts `personal/pi/{sc,cl}/AGENTS.md`: delegation policy, child roles, review loop, caps, retry rule, todo mandate, tab cleanup.
2. `shared/workflows/fan-out.js`: parallel child launcher. Returns one row per task (`ok`, full reply).
3. `shared/bin/close-child-tabs`: manual cleanup of idle child Pi tabs.
4. `shared/pi/extensions/workers.ts`: legacy tools `worker_spawn/list/send/result/close`, a watcher, and "Worker update" user messages. Active only when the cwd has `workers.json`.
5. `shared/pi/extensions/report.ts`: pure logic for worker state changes.
6. `shared/pi/extensions/self-reload.ts`: reloads pi mid-session when package files change.
7. `shared/rex/workers.lua`, `watch.lua`: Rex-side spawn, send, result and watch.
8. `settings.json` `subagents.agentOverrides`:
   - scout `claude-sonnet-5`/low;
   - worker `claude-opus-5-5`/low;
   - reviewer `claude-opus-5-5`/high, with tools that include `bash` and `contact_supervisor`.
9. `settings.json` defaults: `claude-opus-5-5`, thinking `high`. Legacy `worker_spawn` children inherit these.
10. `settings.json` `packages`: nine packages load in every session (mcp-adapter, web-access, context-mode, claude-bridge, subagents, streaming-voice, buzz-pi ×2 entries, antigravity). There is no `compaction` key, so pi's defaults apply.
11. `personal/package.json`: pi package manifest.

**Provenance:**

| Component | Provenance |
|---|---|
| (1) | Uncommitted. No recorded failure or model. |
| (2), (3) | Uncommitted. The "3 at a time" cap is tied to a server failure ("more at once fails on the server"). That is an environment limit, not a model limit. |
| (4) | bb2601c/c23ef37 ("workers are for work", "rules in one place"). No model failure recorded. |
| (6) | db6f663 ("Pi reloads itself when pi-rex-workers changes"). An ops convenience, not a model failure. |
| (8)–(10) | Unknown - lookup skipped (not in git). |

## Findings

### High

**F1. Standing delegation mandate.** Tags: H2 Delegation, Mis-calibrated sub-agents.
- **Location:** `personal/pi/sc/AGENTS.md:10-13`, `personal/pi/cl/AGENTS.md:12-15`.
- **Evidence:** "Standing instruction for this folder: delegate project work with the `subagent` tool without asking first." / "Your job is to hand out work, not to do it."
- **Assumption:** without a mandate, the lead would do the work itself.
- **Tuned for:** unknown (uncommitted).
- **Why obsolete:** The Fable 5.2 section says "where prompts invite delegation it delegates readily", and that subagents "can be a large part of a session's cost". Its fix is to turn a mandate into guidance on when delegation pays, with cost first. One real constraint stays: project work runs on the server and the orchestrator runs on the Mac. That location rule is kept.
- **Action:** `rewrite` (hunk A).
- **Related flag (no hunk):** the `subagent` tool description lives in pi-subagents, outside the project. Per the Fable 5.2 section, rewrite it there with cost first if over-delegation continues. Also check whether `worker.md` gives workers the `subagent` tool, because the lead's prompt does not reach a child's loop.

### Medium

**F2. Scout → worker split for one change.** Tags: H1 specialists that run one after another and read the same data, Fixed process guidance.
- **Location:** SC:42-44, CL:43-45.
- **Evidence:** "One step per child: `scout` to look (read-only), `worker` to change things, `reviewer` to check."
- **Assumption:** one agent cannot look and change in one loop.
- **Tuned for:** unknown (uncommitted, tied to no failure).
- **Why obsolete:** The scout reads the project. The worker then starts cold and reads the same files again, working from a lossy summary. Each hand-off also adds an orchestrator wake. Per the Opus 5.5 section, the worker model is strongest at "carrying a change through a large repository until its tests pass".
- **Action:** `rewrite` (hunk B). The worker owns look, change and test. Keep the scout for read-only questions that run in parallel. Fold this in first, before F3.

**F3. Reviewer after every worker.** Tags: H1 reviewer row, Redundant review steps.
- **Location:** SC:48-51, CL:49-52.
- **Evidence:** "When a worker reports done, start a fresh `reviewer` in the same folder … On FAIL, send the findings to a worker, at most 2 rounds".
- **Assumption:** a second look improves every result.
- **Tuned for:** unknown (uncommitted).
- **Why obsolete:** The reviewer runs on the same model as the worker, below the lead's tier, on every step of work that fits one context. It starts cold and re-runs the tests the worker could have run. Keep-list item 5 still applies: a check against the done condition stays, but it runs once on the finished run, and as a deterministic test/build result where one exists. The Opus 5.5 section reports better code review and fewer false alarms, which supports checking once rather than twice.
- **Action:** `rewrite` (hunk C). Keep the 2-round cap (class 3).

**F4. Mandatory `todo_write`.** Tags: H1 todo/plan tool, Reasoning scaffolds.
- **Location:** SC:56, CL:57.
- **Evidence:** "Track a run of several steps with `todo_write`."
- **Assumption:** the model loses the plan.
- **Tuned for:** unknown.
- **Why obsolete:** Current models plan in their own output. Each required call adds a request that re-reads about 230k tokens. Keep the line only if you actually watch the pi TUI's todo display.
- **Action:** `remove` (hunk D).

**F5. A whole worker spawned to run `git worktree add`.** Tag: Group 4, an LLM running a fixed, deterministic step.
- **Location:** SC:45-47, CL:46-48.
- **Evidence:** "first have one worker make a git worktree per part (`git worktree add ../<repo>-<part> -b <part>`)".
- **Why obsolete:** The inputs fully determine the output. It costs a cold Opus child plus an orchestrator wake for one shell command.
- **Action:** `rewrite` (hunk E). The orchestrator runs it itself over `ssh allthings-dev`.

**F6. An empty child reply counts as success.** Tag: H4 failure that looks like success.
- **Location:** `shared/workflows/fan-out.js:10-14`.
- **Evidence:** `ok: r.status === "fulfilled"` with `String(r.value.output ?? "")`.
- **Assumption:** a child that resolved has reported.
- **Tuned for:** unknown (uncommitted).
- **Why it's a problem:** A child that ends with no text shows up as `ok: true` with an empty reply. The orchestrator treats it as done or spends a turn finding out.
- **Action:** `rewrite` (hunk F).

**F7. No per-task token accounting across orchestrator and children.** Tag: Group 4 "No token accounting".
- **Location:** spans the setup (pi session logs on the Mac and on `allthings`).
- **Evidence:** your figures are per session. Nothing adds up one task's orchestrator turns plus every child it spawned, by billing class.
- **Why it matters:** every measurement below needs cost per completed task.
- **Action:** `add` a roll-up keyed by the orchestrator session ID: uncached input, cache writes, cache reads and output, plus spawns and orchestrator turns per task. No hunk, because pi's session-file schema is outside this audit's scope and I could not verify field names.

**F8. "Time matters" signal is missing.** Tag: No sense of time. Worth adding: elapsed time.
- **Location:** both `AGENTS.md` files, the intro and the brief rule.
- **Why:** You said wall-clock time matters. Runs are long and the lead has sub-agents. Nothing tells either the lead or the children that time counts.
- **Action:** `add` (hunks G1/G2) the sentence, in the system prompt and in every brief. Each adds about 30 tokens per request, which is negligible against about 230k per turn.
- **Clock part, not proposed as code:** an elapsed-seconds clock would need a pi extension hook that appends it after the last message without rewriting `system`. The extensions directory was not audited, so I'm not proposing one.
- **Tuned for:** none (a missing piece).

**F9. Client-visible actions are gated only by the brief.** Tag: H3 security guardrail that relies on the model.
- **Location:** CL:6-7.
- **Evidence:** "Anything a client's customers will see (a sent email, a published page, a charge) needs the user's OK first. Say so in the worker's brief."
- **Why it's a problem:** Workers have a shell in the client project. Nothing structural stops a send, a publish or a charge.
- **Action:** `flag`. Add a structural boundary, for example: no production send/publish/billing credentials in the worker's environment, or a gated tool for those actions. Keep the prompt rule.

**F12. Spawn ceilings exist only in prose.** Tag: H2 Delegation / class 3.
- **Location:** SC:15-20 ("up to 10"), SC:28 ("3 at a time"), SC:51 ("at most 2 rounds"), and the same lines in CL.
- **Action:** `measure` spawns per task, relaunches, and review rounds per task. Then move the ceilings into `fan-out.js`. Today, concurrency holds only because the orchestrator passes `globalConcurrencyLimit`; the workflow itself does `Promise.allSettled` over every task. No new values.

### Low (flag or measure, no hunk)

- **F10. Effort per route** (H3 effort; `settings.json` `agentOverrides`, `defaultThinkingLevel`). `measure`, as a cost-per-completed-task sweep:
  - Orchestrator (Fable 5.2): start at `high`, also run `medium`. The section notes it "thinks before almost every reply" at `high`.
  - Worker (Opus 5.5): currently `low`. The section's suggested start is `medium`; test `low`/`medium` and count early stops and relaunches.
  - Reviewer: currently `high`. Measure it after F3.
  - Legacy `worker_spawn` children: they pass no thinking level (`workers.ts:101`), so they inherit `high`.

  Caveat: how pi's `low`/`high` map to API `effort` is decided in pi-claude-bridge, which was not audited. Confidence is Low because provenance is unknown (lookup skipped).
- **F11. Compaction and the fixed part** (H4 compaction row). There is no `compaction` key, so pi's default applies. The 230k-per-turn average is above the API's 150K default. `measure` compactions per session and the fixed part's share of each request. Things that make the fixed part large:
  - nine packages loaded into the orchestrators, including streaming-voice, antigravity, web-access and the MCP adapter (check which of these register tools; defer or skip them in orchestrator sessions);
  - about 25 skills listed in the system prompt;
  - the appended `~/.agents/AGENTS.md`;
  - `fan-out.js` returning every child's full reply.

  Measure reply bytes per child. If they are large, ask for shorter reports in the brief, or save the full reply to a file and return the head plus the path.
- **F13. Legacy tool guidance contradicts the new path** (H4 "told vs does"; `workers.ts:85` vs SC:10).
  - `worker_spawn`'s guideline says project work goes through `worker_spawn`, while `AGENTS.md` says `subagent`. If an orchestrator cwd still has `workers.json`, both near-duplicate spawn paths load at once.
  - `flag`: finish the retirement. Removing `workers.ts` isn't proposed because `el/` may import `shared/pi/extensions` and it was not checked.
  - `worker_close` (`workers.ts:170`) also costs one extra call per worker.
- **F14. Mid-session reload** (H3 history edit / H4 cache break; `self-reload.ts:40-48`, `workers.ts:33`).
  - A file change reloads pi. If tool text changed, the system prompt or tools change mid-conversation: the cached prefix is rebuilt and, on Fable 5.2, history-editing checks can return a 400.
  - The watch list includes `shared/rex/`. `workers.lua` is read fresh on every call, so changes there don't need a reload.
  - `flag`: the function is exported and `el/` was not checked.
- **F15. Fixed chores done by the model** (Group 4): the launch-retry rule (SC:54-55) and running `close-child-tabs` at the end of a run (SC:57-58). Each costs orchestrator turns. `flag`: move them into code (a retry inside `fan-out.js` once the pi-subagents error shape is confirmed; cleanup when the last child settles).
- **F16. Wake-up promise** (H3 notification row; SC:52). "a finished or blocked child wakes you". `flag`: confirm in pi-subagents that a *blocked* child (`contact_supervisor`) also wakes an idle orchestrator.
- **F17. Scout on an older model** (Group 4). The scout is pinned to `claude-sonnet-5`, a previous-generation model that is not on your target list. The Fable 5.2 section says to "check which model the harness runs them on". `flag`: choosing the model is your call.
- **F18. Stale manifest** (other; `personal/package.json:5-7`). It declares `./pi/skills` and `./pi/extensions`, and neither exists. `flag`.

## Proposed diff (not applied)

Labels: A, B, C, D, E and G change behaviour. F is mechanical.

```diff
--- a/personal/pi/sc/AGENTS.md
+++ b/personal/pi/sc/AGENTS.md
@@ -5,2 +5,3 @@   [G1 — F8, behavioral]
 
 - Never touch Enrich Layer or client work. Client projects belong to the CL orchestrator.
+- Time matters here: do not spend time that can be avoided, and the earlier a correct result is obtained, the better.
@@ -10,4 +11,9 @@   [A — F1, behavioral]
-Standing instruction for this folder: delegate project work with the `subagent` tool without asking first.
+Standing instruction for this folder: project work runs on the server, so it goes to a child agent through the
+`subagent` tool; launch one without asking first.
 
-Your job is to hand out work, not to do it. Answer knowledge questions yourself, with this session's skills and
-tools. Project work (changing code, builds, tests, deploys, long jobs) goes to child agents.
+Answer knowledge questions yourself, with this session's skills and tools. Project work (changing code, builds,
+tests, deploys, long jobs) goes to child agents. Every child costs a cold start: it re-reads the project, and its
+report stays in this conversation, which every later turn re-reads. A child pays for itself when it owns a part
+that runs in parallel with others, or a long job; it does not when it re-reads what another child just read.
+Use the fewest children the work allows.
@@ -42,3 +48,4 @@   [B — F2, behavioral]
-- One step per child: `scout` to look (read-only), `worker` to change things, `reviewer` to check. Write each
-  task as a full brief (goal, done condition, facts and files, constraints, what to report): the child knows
-  nothing else. Never give a server child a path on this Mac.
+- A `worker` owns its part end to end: it looks, makes the change, and runs the project's tests or build, and
+  its report includes that result. Use a `scout` only for read-only questions with no change to follow. Write
+  each task as a full brief (goal, done condition, facts and files, constraints, what to report, and "Time
+  matters here" as above): the child knows nothing else. Never give a server child a path on this Mac.
@@ -45,3 +52,4 @@   [E — F5, behavioral]
-- Two children never write in the same folder. For several writers in one repository, first have one worker
-  make a git worktree per part (`git worktree add ../<repo>-<part> -b <part>`), then give each writer its own
-  worktree as `cwd`. Readers can share a folder.
+- Two children never write in the same folder. For several writers in one repository, first make a git
+  worktree per part yourself:
+  `ssh allthings-dev 'cd /home/charles/Code/<repo> && git worktree add ../<repo>-<part> -b <part>'`,
+  then give each writer its own worktree as `cwd`. Readers can share a folder.
@@ -48,4 +56,7 @@   [C — F3, behavioral]
-- When a worker reports done, start a fresh `reviewer` in the same folder with the done condition and the
-  worker's report, not your plan. Tell it to run the project's tests or build itself and to edit nothing (it has
-  a shell for this, and uses it only when the brief asks). On PASS, accept. On FAIL, send the findings to a
-  worker, at most 2 rounds, then ask me. You decide; you do not review.
+- When a worker's report shows the done condition met by the tests or build it ran, accept it. Start a fresh
+  `reviewer` once per run, on the finished result rather than after each worker, only when the done condition
+  cannot be checked that way or the change deploys or migrates data: give it the done condition and the
+  workers' reports, not your plan, and tell it to run the project's tests or build itself and to edit nothing
+  (it has a shell for this, and uses it only when the brief asks). On PASS, accept. On FAIL, send the findings
+  to a worker, at most 2 rounds, then ask me. You decide; you do not review.
@@ -56,1 +67,0 @@   [D — F4, behavioral]
-- Track a run of several steps with `todo_write`.
```

`personal/pi/cl/AGENTS.md` gets the same hunks at CL:8 (G1), 12-15 (A), 43-45 (B), 46-48 (E), 49-52 (C) and 57 (D). One difference in hunk C: replace "deploys or migrates data" with "deploys, migrates data, or reaches the client's customers".

```diff
--- a/shared/workflows/fan-out.js
+++ b/shared/workflows/fan-out.js
@@ -10,5 +10,11 @@   [F — F6, mechanical]
-const rows = settled.map((r, i) => ({
-  key: tasks[i].key,
-  ok: r.status === "fulfilled",
-  reply: r.status === "fulfilled" ? String(r.value.output ?? "") : String(r.reason && r.reason.message ? r.reason.message : r.reason),
-}));
+const rows = settled.map((r, i) => {
+  const key = tasks[i].key;
+  if (r.status === "rejected") return { key, ok: false, reply: String(r.reason && r.reason.message ? r.reason.message : r.reason) };
+  const reply = String(r.value.output ?? "");
+  // A child that ended without a reply has not reported; its work is unconfirmed.
+  if (!reply.trim()) return { key, ok: false, reply: "The child ended with no reply, so its work is unconfirmed." };
+  return { key, ok: true, reply };
+});
```

## Verification plan

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

1. **First (free): F7.** Build the per-task roll-up and record a baseline. Track:
   - tokens by billing class;
   - spawns per task and orchestrator turns per task;
   - relaunches;
   - wall-clock time;
   - whether the task completed.
2. **Build a task set.** You have no eval, so this comes first: 20–30 real SC/CL tasks from the last 14 days plus the hardest ones that fail today, each with a checkable done condition. Before loosening the review step, add tasks the current reviewer caught.
3. **Test one finding at a time, in this order:** B → C → A → E → D → G → F. Run the baseline 3 times. A difference within the spread of those runs is no result. Compare cost per completed task, spawns, turns and time, not only pass rate. Then run the F10 effort sweep, then F11.
4. **Cost.** On the Max window, about 25–30 tasks × (3 baseline + about 2 runs × 7 changes) is roughly 400+ orchestrator task runs. That is several times your current two-week volume. A practical start is 10 tasks per change for keep/revert decisions, with the full set reserved for the combined final configuration.
5. **If a change regresses,** read the failing transcripts before reverting.
6. **Re-run this audit** whenever a model or harness changes.
