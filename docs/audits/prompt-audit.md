# Prompt audit: pi orchestrator and subagent surfaces

## Scope, targets and limits

- **Project root:** `/Users/charles/Code/pi-rex-workers`, the working directory. Git history was available (git 2.50.1, all `.git` safety checks passed). Files outside the project were audited without history.
- **In-project files audited:**
  - `personal/pi/sc/AGENTS.md` and `personal/pi/cl/AGENTS.md`. These are the targets of the orchestrator `AGENTS.md` symlinks.
  - The `promptGuidelines` in `shared/pi/extensions/workers.ts`.
  - `shared/workflows/fan-out.js`, which the orchestrator files call.
  - I also read parts of `PLAN.md` as evidence. It is not a prompt surface.
- **Uncommitted text:** blame shows that the "How work gets done" section in both orchestrator files is uncommitted, so it is newer than any committed line. `fan-out.js` is untracked.
- **Files outside the project that you named (read only, no history):**
  - `~/.agents/AGENTS.md`
  - `~/.pi/agent/AGENTS.md`, which is a symlink to `~/.agents/pi/AGENTS.md`
  - `pi-subagents/agents/{scout,worker,reviewer}.md`
  - `~/.agents/skills/*/SKILL.md` (23 files). I read the four personal skills in full: `mdv`, `rex`, `spawn-session` and `work-locally`. For the 19 third-party skills I ran the pattern searches and read only the matching lines.
- **Not read:**
  - `~/.pi/agent/settings.json` (`agentOverrides`) and the orchestrator `.pi/settings.json` files. The audit rules exclude a coding agent's settings files. I took the override values from your message and from `PLAN.md:105-113`.
  - `~/.agents/pi/agents/builder.md` and `verifier.md`. You didn't name them, so they are reported by path only.
  - `el/` was excluded from every search. One `find` listed a single filename under it; I opened nothing.
- **Not probed:** absolute paths written in the prompts (`/Users/charles/.../close-child-tabs`, the `fan-out.js` path). The audit rules don't allow probing them. The relative copies, `shared/bin/close-child-tabs` and `shared/workflows/fan-out.js`, exist.
- **Target models:**
  - Orchestrator files, `workers.ts` and skills: **Claude Fable 5.2**.
  - `~/.agents/AGENTS.md` and `~/.pi/agent/AGENTS.md` load in child sessions too, so they were checked against both **Fable 5.2** and **Opus 5.5**.
  - `worker.md` and `reviewer.md`: **Claude Opus 5.5**.
  - `scout.md`: its pinned model, **Claude Sonnet 5**.
- .env files, credential files, private keys, and a coding agent's settings and MCP files are outside this audit, so a prompt or model ID kept in one may not have been checked.

## Summary

**Most of the token use comes from how the loop is shaped, not from what the prompts say. The prompts make that shape worse in three ways.**

1. **Every change becomes a chain of children.** The orchestrator files say "One step per child: `scout` to look, `worker` to change things, `reviewer` to check" (`sc:42`), and a fresh reviewer is required after every worker (`sc:48-51`). That is 2–3 children per change, plus up to 2 fix rounds. Your numbers fit this: 388 spawns over 80 sessions is about 4.9 per session.
   - Each child starts fresh and re-reads the project.
   - Each async child that finishes wakes the orchestrator for another turn, and that turn re-reads about 230k cached tokens.
   - The Fable 5.2 migration guidance says to review prompt lines that push delegation first.
   - `PLAN.md:140` plans to run scout → worker → gate → reviewer as one workflow, which would wake the orchestrator once instead of once per step. That is not built yet.
2. **Compaction is requested in prose, not enforced** (`~/.pi/agent/AGENTS.md:15`). Long sessions average about 230k cached tokens per turn over about 110 turns, which is roughly 25M cached tokens per session. The rule is not taking effect; this needs a config threshold, not a sentence.
3. **Contradictions between files cost extra rounds and turns:**
   - The orchestrator acts on "PASS"/"FAIL", but `reviewer.md:41` returns "BLOCK / OK / OK with notes".
   - The reviewer's own system prompt still says "Do not use shell commands" (`reviewer.md:26`), while its brief tells it to run tests.
   - `~/.agents/AGENTS.md:17` tells every pi session to spawn builder, verifier and implementer subagents with `model: opus`. In pi that loop is disabled, and the subagents get their models from `agentOverrides`.

**Findings by group:**

| Group | Findings |
|---|---|
| 1. Dated prompt text | 8 |
| 2. Brittle configuration files | 6 |
| 3. Tool descriptions | 1 |
| 4. Request config and architecture | 3 (no request-building code was in scope; this covers the subagent roster and model settings) |

## Findings (highest confidence first)

| # | Location | Evidence | Pattern | Why it no longer fits | Conf. | Action |
|---|---|---|---|---|---|---|
| H1 | `personal/pi/sc/AGENTS.md:48-51`, `cl/AGENTS.md:49-52` vs `reviewer.md:41` | "On PASS, accept. On FAIL, send the findings…" vs "Merge verdict: BLOCK, OK, or OK with notes" | G2 contradiction | The orchestrator acts on verdicts the reviewer never returns, so Fable has to guess how to map them, and "OK with notes" is ambiguous. `PLAN.md:61` intended PASS/FAIL. | High | `rewrite`: the brief asks for PASS/FAIL; the review gate itself is unchanged |
| H2 | `~/.agents/AGENTS.md:17` | "Delegated coding and verification (builder, verifier, implementer subagents) run on Opus; pass `model: opus` when spawning them." | G2 contradiction; 1d pinned names; delegation | Contradicts `~/.pi/agent/AGENTS.md:3` ("builder → verifier working loop is disabled") and the scout/worker/reviewer roster, whose models come from `agentOverrides` (`PLAN.md:108`). In pi, "implementer" is an alias of `worker` (`worker.md:4`), and builder/verifier still resolve to the old user agents. An explicit `model: opus` probably overrides the `agentOverrides` model; this is inferred, since I didn't check the pi-subagents code. This file affects every project and also Claude Code. | High | `rewrite`; Claude Code mechanics go to `~/.claude/CLAUDE.md` (flagged, not read) |
| M1 | `sc:42-44`, `cl:43-45` | "One step per child: `scout` to look (read-only), `worker` to change things, `reviewer` to check." | 1d standing delegation mandate (mis-calibrated sub-agents) | Fable 5.2: subagents can be a large share of session cost; review lines that tell the model to delegate. Here it forces a scout before every worker, even though the worker reads code itself (`worker.md:20`). "Project work goes to child agents" stays: it matches the machine split (`PLAN.md:44`, commit `3839413`). | Medium | `rewrite`: cost first, worker owns a change from start to finish, scout only when needed. `PLAN.md:140` shows the scout step was chosen on purpose, so decline if you want it |
| M2 | `~/.pi/agent/AGENTS.md:3-6` | "disabled for now… The disabled loop lives in `~/.agents/pi/disabled/`…" | G2 history narrative; 1d phrasing that assumes an earlier version | This loads in every session and points the model at disabled files. It is also half-true: `builder.md` and `verifier.md` are still in the active agents folder (see F4). | Medium | `rewrite` to the current rule |
| M3 | `~/.pi/agent/AGENTS.md:13-14` | "Route reads and commands through the sandbox tools." | G2 contradiction with tool contract | Children set `inheritProjectContext: true`, but their tools are a strict allowlist with no `ctx_*` tools (`worker.md:22`). That this file is part of the inherited context is inferred from how pi loads it, not checked. | Medium | `rewrite`: make the rule conditional on the tools existing |
| M4 | `~/.pi/agent/AGENTS.md:15` | "Compact early on long sessions rather than at overflow." | 1d instruction nothing enforces | Your measurement (about 230k cached per turn, about 110 turns) shows it isn't followed. A model can't reliably run compaction because a prose line asks it to. | Medium | `remove`, and set pi's auto-compaction threshold in settings (not checked) |
| M5 | `worker.md:33` | "Use `bash` for inspection, validation, and relevant tests; verify the result when possible." | 1d generic verification ritual + hedge | The Opus 5.5 guidance starts from Opus 5's: delete "verify" lines that name no check. "When possible" reads as permission to skip. The reviewer needs evidence it can read. | Medium | `rewrite` into a specific check: run tests/build, paste output under Validation |
| M6 | `shared/pi/extensions/workers.ts:85` | "Work in a project (…) goes to a worker through worker_spawn." | 1d delegation mandate | Not active: neither the SC nor the CL folder has a `workers.json`. It is older than the orchestrator rule (`c23ef37`) and is being retired. | Medium | `remove`; ideally delete the extension as part of the retirement |
| M7 | `~/.agents/skills/find-skills/SKILL.md:82` | "Example response:" followed by one fixed reply | 1c single gold example | The model copies the length, tone and phrasing of a single example. Third-party skill: a skills update will overwrite the edit. | Medium | `rewrite` the label as illustrative |
| F1 | `sc:48-51`, `cl:49-52`, `work-locally/SKILL.md:67-68` | "When a worker reports done, start a fresh `reviewer`…" | Mandatory reviewer (verification gate) | A review gate you set up on purpose (`PLAN.md:75`, `:186`), so it gets `flag`, not removal. It costs a high-effort Opus run plus an orchestrator turn per change. Narrower option: require the reviewer when the project has no gate command, or for the "risky" cases in `PLAN.md:75`; otherwise accept the gate result plus the worker's Validation output. Your call. | — | `flag` |
| F2 | `reviewer.md:26` vs `sc:49-50` | "Do not use shell commands… Report any test command a supervisor must run." vs "it has a shell for this" | G2 contradiction involving a prohibition | The override adds `bash` (`PLAN.md:112`), but the prohibition is still in the reviewer's own system prompt. Opus tends to settle on the more cautious rule, and the orchestrator can't run commands on the server. Suggested replacement for line 26 in a user-level reviewer override: "Run the checks the brief names with `bash`; edit nothing and run nothing that changes the repository." | — | `flag` (changes a prohibition) |
| F3 | `work-locally/SKILL.md:17` vs `:67-68` | "Do the work in this session when one agent is enough" vs "a fresh `reviewer` to check before anything counts as done" | G2 contradiction | It is unclear whether work done directly in the session still needs a reviewer subagent. This is part of the F1 review gate. | — | `flag` |
| F4 | `~/.agents/pi/agents/builder.md`, `verifier.md` (via the `~/.pi/agent/agents` symlink) | (not read) | G4 duplicate subagents | They are still discoverable next to `worker`/`reviewer`, and H2 points the model at them. `PLAN.md:174` already plans to remove them. | — | `flag`: move them into `~/.agents/pi/disabled/` |
| F5 | `shared/workflows/fan-out.js:13` | `reply: … String(r.value.output ?? "")` | G3 oversized tool result | Up to 10 full child replies land in the orchestrator's context and are re-read on every later turn. `PLAN.md` principle 2 intends the orchestrator to read only short files. | — | `flag` → `harness-audit` |
| F6 | `agentOverrides` scout (from your message; `PLAN.md:108`) | `claude-sonnet-5` | G4 pinned older model | Claude Sonnet 5.5 succeeds it at the same list price. The pin was chosen on purpose. | Low | `flag` |
| F7 | Worker `thinking: low` vs reviewer `high` | `PLAN.md:75` | G4 effort placement | The step that writes the code thinks least and the step that checks it thinks most. Opus 5.5's default is `medium`. Measure the FAIL-round rate at low vs medium. | Low | `flag` |
| F8 | `sc:56`, `cl:57` | "Track a run of several steps with `todo_write`." | 1b "plan before acting" | Fable 5.2 plans without being told, and each call is another step that re-reads the cached context. It also drives a todo widget you see (`PLAN.md:158-159`), so it is partly a feature you see. | Low | `flag` |
| F9 | `sc:53-55` | "for any other launch failure, stop and tell me." | Fable 5.2 "check the validation steps" | A blanket stop on ordinary launch errors can block autonomous runs. Low priority. | Low | `flag` |

**No findings in:** the rest of `~/.agents/AGENTS.md` (the hosting and EL rules are reasoned controls), `scout.md`, and the `mdv`, `rex` and `spawn-session` skills. The pattern searches over the third-party skills turned up nothing else: the all-caps hits in `hono:516` and `durable-objects:122` give their reasons, and the numbered steps in `turnstile-spin` cover a fragile auth flow.

## Proposed diff

**Before applying:**
- Edits to `~/.agents/AGENTS.md` affect every project and Claude Code.
- Edits to `~/.agents/pi/AGENTS.md` affect every pi session, children included.
- Edits to `pi-subagents/agents/*.md` are lost when the package updates, so put M5 in your reviewer/worker override or a user-scope copy instead.
- Apply prompt changes in new sessions.

**H1: ask the reviewer for the verdict the orchestrator acts on**
```diff
--- a/personal/pi/sc/AGENTS.md
+++ b/personal/pi/sc/AGENTS.md
@@ -48,4 +48,5 @@
 - When a worker reports done, start a fresh `reviewer` in the same folder with the done condition and the
-  worker's report, not your plan. Tell it to run the project's tests or build itself and to edit nothing (it has
-  a shell for this, and uses it only when the brief asks). On PASS, accept. On FAIL, send the findings to a
-  worker, at most 2 rounds, then ask me. You decide; you do not review.
+  worker's report, not your plan. Tell it to run the project's tests or build itself, to edit nothing (it has
+  a shell for this, and uses it only when the brief asks), and to end with PASS or FAIL against the done
+  condition. On PASS, accept. On FAIL, send the findings to a worker, at most 2 rounds, then ask me. You
+  decide; you do not review.
```
```diff
--- a/personal/pi/cl/AGENTS.md
+++ b/personal/pi/cl/AGENTS.md
@@ -49,4 +49,5 @@
 - When a worker reports done, start a fresh `reviewer` in the same folder with the done condition and the
-  worker's report, not your plan. Tell it to run the project's tests or build itself and to edit nothing (it has
-  a shell for this, and uses it only when the brief asks). On PASS, accept. On FAIL, send the findings to a
-  worker, at most 2 rounds, then ask me. You decide; you do not review.
+  worker's report, not your plan. Tell it to run the project's tests or build itself, to edit nothing (it has
+  a shell for this, and uses it only when the brief asks), and to end with PASS or FAIL against the done
+  condition. On PASS, accept. On FAIL, send the findings to a worker, at most 2 rounds, then ask me. You
+  decide; you do not review.
```

**H2: remove the disabled pi roster and its model parameter from the shared file**
```diff
--- a/Users/charles/.agents/AGENTS.md
+++ b/Users/charles/.agents/AGENTS.md
@@ -17 +17,2 @@
-- Model split: the main conversation runs on the strongest model available (Fable). Delegated coding and verification (builder, verifier, implementer subagents) run on Opus; pass `model: opus` when spawning them.
+- Model split: the main conversation runs on the strongest model available (Fable); delegated coding and
+  review run on Opus. Each tool's own file says which agents to use and how they get their model.
```
If Claude Code still uses builder/verifier agents with `model: opus`, that sentence belongs in `~/.claude/CLAUDE.md`. I didn't read that file, so that part is flagged only.

**M1: base delegation on cost, with one worker per change**
```diff
--- a/personal/pi/sc/AGENTS.md
+++ b/personal/pi/sc/AGENTS.md
@@ -42,3 +42,6 @@
-- One step per child: `scout` to look (read-only), `worker` to change things, `reviewer` to check. Write each
-  task as a full brief (goal, done condition, facts and files, constraints, what to report): the child knows
-  nothing else. Never give a server child a path on this Mac.
+- Each child starts from nothing: it re-reads the project, and its report wakes you for another turn. Use as
+  few as the task needs. A `worker` reads the code it needs and runs the checks itself, so a change goes to
+  one worker. Use a read-only `scout` only when the information is the deliverable, or when you cannot write
+  the worker's brief without it. `reviewer` checks, as below. Write each task as a full brief (goal, done
+  condition, facts and files, constraints, what to report): the child knows nothing else. Never give a
+  server child a path on this Mac.
```
```diff
--- a/personal/pi/cl/AGENTS.md
+++ b/personal/pi/cl/AGENTS.md
@@ -43,3 +43,6 @@
-- One step per child: `scout` to look (read-only), `worker` to change things, `reviewer` to check. Write each
-  task as a full brief (goal, done condition, facts and files, constraints, what to report): the child knows
-  nothing else. Never give a server child a path on this Mac.
+- Each child starts from nothing: it re-reads the project, and its report wakes you for another turn. Use as
+  few as the task needs. A `worker` reads the code it needs and runs the checks itself, so a change goes to
+  one worker. Use a read-only `scout` only when the information is the deliverable, or when you cannot write
+  the worker's brief without it. `reviewer` checks, as below. Write each task as a full brief (goal, done
+  condition, facts and files, constraints, what to report): the child knows nothing else. Never give a
+  server child a path on this Mac.
```

**M2: state the current rule only**
```diff
--- a/Users/charles/.agents/pi/AGENTS.md
+++ b/Users/charles/.agents/pi/AGENTS.md
@@ -3,4 +3,2 @@
-The builder → verifier working loop is disabled for now. Work directly in the main thread; delegate
-only when I ask. Exception: an independent side task may go to its own Rex session via the
-`spawn-session` skill when its criteria are met. The disabled loop lives in `~/.agents/pi/disabled/` (`working-loop.AGENTS.md`,
-`effort-ladder.ts`).
+Work directly in the main thread; delegate only when I ask. Exception: an independent side task may go
+to its own Rex session via the `spawn-session` skill when its criteria are met.
```

**M3: make the sandbox rule conditional on the tools existing**
```diff
--- a/Users/charles/.agents/pi/AGENTS.md
+++ b/Users/charles/.agents/pi/AGENTS.md
@@ -13,2 +13,2 @@
 - The main thread's context is the quota burn rate. Keep it small: no raw file dumps, no raw test
-  output. Route reads and commands through the sandbox tools.
+  output. Where the context-mode tools (`ctx_*`) are available, route large reads and command output through them.
```

**M4: replace the prose with config.** Also set pi's auto-compaction threshold in settings; I didn't read or check the setting name.
```diff
--- a/Users/charles/.agents/pi/AGENTS.md
+++ b/Users/charles/.agents/pi/AGENTS.md
@@ -15 +14,0 @@
-- Compact early on long sessions rather than at overflow.
```

**M5: name the check, and produce the evidence the reviewer reads.** Apply this via an override or user-scope copy.
```diff
--- a/worker.md
+++ b/worker.md
@@ -33 +33 @@
-- Use `bash` for inspection, validation, and relevant tests; verify the result when possible.
+- Use `bash` for inspection, and run the project's tests or build for the change; put the commands and their output under Validation.
```

**M6: remove the dormant delegation mandate.** Better still, delete `workers.ts` as part of the retirement.
```diff
--- a/shared/pi/extensions/workers.ts
+++ b/shared/pi/extensions/workers.ts
@@ -85 +85 @@
-      "Work in a project (changing code, builds, tests, deploys, long jobs) goes to a worker through worker_spawn. Answer knowledge questions in this session with its own skills and tools, and use the skill or tool the user names; never spawn a worker for them.",
+      "Answer knowledge questions in this session with its own skills and tools, and use the skill or tool the user names; never spawn a worker for them.",
```

**M7: mark the example as illustrative**
```diff
--- a/Users/charles/.agents/skills/find-skills/SKILL.md
+++ b/Users/charles/.agents/skills/find-skills/SKILL.md
@@ -82 +82 @@
-Example response:
+Illustrative response (match it to the skill you found; vary the wording):
```

## Verification and next step

**Dependencies on the old wording:** I searched the project for "On PASS", "One step per child", "hand out work" and `todo_write`. They appear only in the two orchestrator files, plus `PLAN.md` for `todo_write`. Searching outside the project is yours to do.

**Measuring:** test one finding at a time on 20–30 real orchestrator tasks from the session logs. For each task, measure:
- spawns
- orchestrator turns
- cached and output tokens
- FAIL rounds
- tasks completed

Start with M4 (the compaction config) and M1, since they act directly on your two measured numbers.

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

**Next step:** run `/claude-api harness-audit` on `fan-out.js`, the async wake-up loop and compaction. That is where most of the 110 turns × 230k comes from (F5, plus the planned single workflow in `PLAN.md:140`).
