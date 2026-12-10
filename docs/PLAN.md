# Plan: speaker + server workers, the "Agent Shapes" way

Source: Yacine Mahdid, *Agent Shapes* (AI Engineer, 2026-12-05),
transcript `~/Downloads/yacine-transcripts/QMtY2ZVLyUY.txt`.

> **Changed on 2026-12-09** after measuring usage and auditing against Anthropic's harness guidance
> (`TODO.md`). What still holds: where work runs, Pi as the harness and Rex as transport, context
> moving as files, a check the doer cannot talk its way past, the speaker deciding without reviewing.
> What was reversed, and why:
>
> - **Principle 4, fixed steps.** The scout → worker → reviewer chain made every change 2–4 cold
>   children, each waking the speaker. One worker now owns a change; phase 3's fixed playbook is
>   optional, for a task that really repeats.
> - **Worker on low thinking.** That fitted small fixed steps. A worker that owns the whole change
>   runs at `medium`, the starting point Anthropic gives for Opus 5.5.
> - **Reviewer by default.** The gate is now the speaker running the project's own test or build
>   command over ssh. A reviewer is for projects with nothing to run and for changes that are
>   expensive to undo. pi-subagents also required a review for every async writer on its own; the
>   worker override clears that (`acceptanceRole: false`).
> - **Enrich Layer** no longer shares these rules: it gets its own Pi setup in its own workspace.

## Where work runs (the one rule)

- Default: children run on the server (`machine: "allthings"`).
- "Work this locally": children run in Rex tabs on the Mac (`machine: "local"`).
- Same tools and workflow either way; only the `machine` value changes. One line in the speaker's
  `AGENTS.md`, no separate system.

## Principles

1. **Pi is the harness, Rex is transport.** Pi (with pi-subagents) plans, runs, steers and checks
   work. Rex only opens terminals on the server and carries bytes between machines.
2. **Context moves as text files.** Every step writes a short Markdown file on the server. Those
   files come back to the Mac; the speaker reads files, never transcripts.
3. **Fable thinks, Opus does.** The speaker (Fable) plans and judges. Doers (Opus) run on low
   thinking because each step is small and its rules are explicit.
4. **Fixed steps, fresh agents, checks the doer can't see.** The talk's working systems (36:44–43:00).
5. **Build in layers.** Each phase works end to end before the next starts.

## Shape

```
You (voice + text)
   │
   ▼
Speaker Pi, Mac ── Fable 5.2 ── reads only .work/<run>/*.md, decides on the verdict
   │  pi-subagents workflow, machine: "allthings"     ▲
   ▼                                                  │ rex cp (files only)
Server Pi children, Rex session "subagents" on allthings
   ├─ scout     Sonnet 5, low      → .work/<run>/scout.md
   ├─ worker    Opus 5.5, low      → .work/<run>/result.md
   ├─ gate      a command, no LLM  → PASS / FAIL  (only where the project has tests/build)
   └─ reviewer  Opus 5.5, high     → .work/<run>/verdict.md   (Fable for risky playbooks)
```

## Who checks, who decides

The speaker does **not** review. It wrote the brief and wants the task done (the talk's
"agents accept each other's work", 19:59), reviewing would fill its context with diffs, and it
can't run anything on the server.

| Step | Who | Job |
|---|---|---|
| Check | Gate (command), if the project has one | Tests/build/lint pass or fail. Most projects have none yet; then the reviewer runs whatever checks exist. |
| Review | Fresh reviewer on the server | Compares `result.md` and the actual files to the done condition; writes `verdict.md` with evidence. Never sees the plan or the speaker's reasoning. |
| Decide | Speaker (Fable) | Reads `verdict.md`: accept, send back with the verdict (max 2 rounds), or ask you. Spot-checks now and then. |

## The files (the only context that travels)

`.work/<run-id>/` in the project folder on the server, gitignored:

| File | Written by | Contents |
|---|---|---|
| `brief.md` | speaker | goal, done condition, constraints, files to look at |
| `scout.md` | scout | relevant files with line numbers, risks, open questions |
| `result.md` | worker | Outcome (done/blocked/failed) · Changed · Checked (commands + output) · Open |
| `verdict.md` | reviewer | PASS/FAIL against the done condition, with evidence |

Each child's final reply already lands on the Mac as a file
(`~/.pi/agent/sessions/.../subagent-artifacts/outputs/<run>/`), so `result.md`/`verdict.md` can simply be
the child's reply. Use `rex cp allthings:<project>/.work/<run-id>/ ~/.pi/work/<project>/<run-id>/` only for
extra files a child writes. Never hand a server child a Mac path.

## Roles and models

| Role | Where | Model | Thinking | Why |
|---|---|---|---|---|
| Speaker | Mac | Fable 5.2 | high | Plans, picks the playbook, judges results. Small context: files only. |
| Scout | server | Sonnet 5 | low | Read-only recon. Already set in `settings.json`. |
| Worker | server | Opus 5.5 | **low** | One small step with explicit rules; thinking is wasted here. |
| Reviewer | server | Opus 5.5 (Fable for risky playbooks) | high | The talk's main failure is sloppy checking (29:27). Don't save here. Risky = deploys, production data, money, or a second round after FAIL; set per playbook. |
| Gate | server | none | — | Optional. Tests/build as a command where they exist; can't be talked into PASS. |

Quota: Fable's weekly cap is separate, and the speaker only reads short files, so it uses little.
Workers on low thinking spend less of the Opus weekly cap. The gmail account has no 5-hour limit,
so long server runs should use it.

## Phases

### 0. Prerequisites
- [x] pi-subagents 0.82.1 → 0.90.0 on Mac and server (fixes remote cwd check #3130 and fresh placed children #3066).
- [x] Upgrade Rex on allthings: `0.1.0~preview.19` → `1.0.2~preview.1`; charles's account server restarted on it.
      `el`'s account server switches when its sessions end.
- [x] Confirm `rex cp allthings:/tmp/x.md /tmp/` works (it does).
- [ ] Mac: Rex app restart to move the local server from preview.25 to the staged 1.0.2 (ends local sessions).

### 1. Test: one child on the server
- [x] Add to `~/.pi/agent/settings.json`:
      `"subagents": { "machines": { "allthings": { "rex": { "ssh": "allthings-dev" }, "cwd": "/home/charles/Code" } } }`
- [x] Run a read-only `scout` on one personal repo with `machine: "allthings"`, `context: "fresh"`.
      5th try passed: ran on `mega` in `/home/charles/Code/chrome_scaler`, result saved on the Mac.
      Three tries failed on pi-subagents 0.82.1 (local cwd check; placed children always got a session file).
      Retry after `/reload` on 0.90.0.
      4th try failed: `~/.pi/agent/pi-subagents` must be mode 0700 (was 0755); fixed on both machines.
- Rule learned: every server child starts with fresh context (no fork/resume on remote).
- [x] Check: tab appears in the server's `subagents` Rex session; result returns to the speaker;
      `rex cp` works. Note: the child's reply already arrives on the Mac as a file
      (`subagent-artifacts/outputs/<run>/context.md`), so `rex cp` is only needed for extra files the child writes.
      Fix: don't give placed children a Mac output path (the scout was handed one and said so).
- Done when all four hold. If Linux placement fails, stop and decide (fix upstream vs keep pi-rex-workers).

### 2. Roles and models
- [x] `subagents.agentOverrides`: `worker` → `claude-bridge/claude-opus-5-5`, `thinking: low`;
      `reviewer` → `claude-bridge/claude-opus-5-5`, `thinking: high`; keep `scout` on Sonnet 5, add `thinking: low`.
- [x] Speaker session default: Fable 5.2, high, set in each orchestrator folder's `.pi/settings.json`
      (SC, CL done and checked; EL at its cutover).
- [x] Same `agentOverrides` on the server, so children resolve the same models.
- [x] `reviewer` override adds `bash` (the packaged reviewer has no shell and could not run the check). Tested:
      worker fixed a failing check in a scratch folder on the server; a fresh reviewer ran it and returned PASS.
- Seen once in 5 launches: "SSH StreamLocal forwarding did not create its local socket"; the retry worked.
- Finished children leave idle Pi tabs in the server's `subagents` session; `rex kill subagents` there clears them.

### 2b. Local work and fan-out

- [x] Skill `work-locally` (`~/.agents/skills/work-locally`): "do this local" keeps the task on the machine the
      session runs on; extra agents open as tabs of this Rex session (`machine: "local"`). Checked from the SC folder.
- [x] Extension `rex-session` (`~/.agents/pi/extensions`): sets `REX_SESSION`, which `machine: "local"` needs and
      Rex does not set.
- [x] Orchestrator rule: decide the split first; up to 10 children when the parts do not wait on each other,
      one child or a chain when they do.
- [x] `shared/workflows/fan-out.js`: starts a few at a time, keeps going when one fails, returns a row per task.
      Checked: 10 of 10 on the server at 3 at a time (3 min); 4 of 4 locally at once (35 s).
- [x] `shared/bin/close-child-tabs [ssh host]`: closes finished children's tabs and keeps the `subagents` session.
- [x] Shared ssh connection for `allthings-dev` and `allthings-el` in `~/.ssh/config`: 0.7 s per call instead of 4-10 s.
- [x] Settings moved into their source (`~/.agents/pi/settings.json`, `settings.mac.json`); `install.sh` would
      otherwise have reverted them.
- What failed on the way, all on the server: 10 and 8 children started at once (0 and 1 succeeded). Causes:
  slow ssh, a 10 s wait limit while the first child creates the `subagents` session, and 8 Pis not starting in
  time. The server was at load 70-90 on 8 cores the whole time, almost all of it the `el` account's
  company-pages-pipeline. Retest the limit of 3 when the server is idle.
- Not solved: several writers in one repository on the server need worktrees made by hand; pi-subagents makes
  none on another machine.

### 3. First playbook (fixed steps)
- [ ] Pick one task you repeat (open decision below).
- [ ] Write it as a pi-subagents workflow: brief → scout → worker → gate (if the project has tests/build) → reviewer → speaker decides; on FAIL the worker gets `verdict.md`, max 2 rounds.
- [ ] The playbook names its reviewer model: Opus high by default, Fable if risky.
- [ ] Each step's reply is its file (scout.md, result.md, verdict.md); `rex cp` only for extra files.
- Done when one real task runs start to finish and you only read `result.md` + `verdict.md`.

### 4. Move the orchestrators, retire pi-rex-workers

Same rules in every orchestrator's `AGENTS.md` ("How work gets done"); the only difference is the machine,
because Enrich Layer and personal work are separate server accounts:

| Orchestrator | Folder on the Mac | Machine | Server account | Projects under |
|---|---|---|---|---|
| SC | `~/Code/smolcapital/orchestrator` | `allthings` | `charles` | `/home/charles/Code` |
| CL | `~/Code/clients/orchestrator` | `allthings` | `charles` | `/home/charles/Code`, only the folders its `AGENTS.md` lists |
| EL | `~/el/orchestrator` | `allthings-el` | `el` | `/el/code/enrichlayer` |

- [x] Machine entries `allthings` and `allthings-el` in user settings; ssh alias `allthings-el` (user `el`).
- [x] `el-boundary` blocks a `subagent` call that names `allthings-el` outside `~/el`, or `allthings` inside it.
- [x] Install `pi-todo` (`git:github.com/CharlesSOo/pi-todo`, `todo_write` + widget) in the SC, CL and EL
      orchestrator folders, so each orchestrator tracks a run's steps in its own todo list.
- [x] SC and CL: rules in `AGENTS.md`, worker tools and `workers.json` removed, Fable 5.2 default.
      Checked: Pi started in the SC folder delegated a scout to `allthings` by those rules and got its report.
- [ ] EL cutover. The `el` account is ready and nothing running there was stopped: pi-subagents 0.90.0 (it loads on
      `el`'s Pi 1.5.2), `~/.pi/agent/pi-subagents` at 700, the three `agentOverrides`. `el`'s Rex server is still
      preview.19 and that is fine: `rex window new` and the bridge work on it.
  - Blocked on one thing: a child started on `el` needs about 30 s to bring up its bridge while the server is at
    load 75 (18 s on `charles`), and pi-subagents gives up at 30 s (`PLACED_MANIFEST_DEADLINE_MS`, a constant).
    4 of 4 real launches failed with "did not start the pi-subagents bridge"; a hand-started Pi with the same
    settings published its bridge at 30 s. Not a version problem.
  - [ ] When the load is gone (the company-pages-pipeline run ends): start a scout on `allthings-el`. If it
        passes: `~/el/orchestrator` drops the `pi-rex-workers` package, gets the rules with `allthings-el`,
        loses `workers.json`, starts on Fable 5.2. Check with a scout started from that folder.
  - Until then the EL orchestrator keeps the worker tools, which work.
- [ ] Then delete `shared/rex/*.lua`, `workers.ts`, `report.ts`, `self-reload.ts` and their tests.
- [x] `~/.agents/pi/agents/builder.md` and `verifier.md` moved to `pi/disabled/agents/`; the "Model split"
      line is gone from `~/.agents/AGENTS.md` (2026-12-09).
- Not carried over: CL's `workers.json` refused folders outside its list. That is now a rule in its `AGENTS.md`
  only; pi-subagents has no folder allowlist.

### 5. Outcomes and the improvement loop
- [ ] Each run appends one line to `~/.pi/work/outcomes.jsonl`: project, playbook, verdict, rounds, duration, accepted by you.
- [ ] Weekly: an analyst child reads failed runs and proposes edits to playbooks, `AGENTS.md` or skills. You approve each.
- [ ] Long jobs: goal missions with a token budget, so work continues between your turns.

## Open decisions
1. **First playbook:** which task do you repeat most?
2. ~~Reviewer model~~ Decided: separate reviewer, Opus high by default, Fable for risky playbooks; the speaker decides on the verdict.
3. **Speaker location:** Mac (now) or server later (survives laptop sleep; voice bridge already on port 47811)?
4. ~~Rex upgrade on allthings~~ Done.

## Not now
Shared worker board, agent-to-agent messages, automatic stall nudges, sandbox hardening.
Add only if `outcomes.jsonl` shows the need.
