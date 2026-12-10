# Orchestrator improvements

Goal: less time and fewer tokens per task, with an orchestrator you can always talk to. State as of
2026-12-10. Open work first; what was found and done is below it.

Sources: [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/),
[Safely scaling multi-agent teams](https://claude.dev/blog/safely-scaling-multi-agent-teams-with-fable-5-2/),
[Dynamic workflows](https://claude.dev/blog/a-harness-for-every-task-dynamic-workflows-in-claude-code/),
the Opus 5, Opus 5.5 and Fable 5.2 prompting docs, and the claude-api skill's audits run in Pi
(`docs/audits/`).

## Next: the orchestrator stays answerable while work runs

**The problem.** Pi hands a message typed during a run to the model only between tool calls: a
steering message "after the current assistant turn finishes executing its tool calls", a follow-up
after the run (Pi `docs/how-pi-works.md:13`, `docs/extensions.md:1645-1646`). One long tool call
therefore makes the session deaf for as long as it lasts. On 2026-12-10 a `sleep` loop waiting on a
Rex session held a session for 26 minutes.

**What already works.** An async pi-subagents child: the orchestrator ends its turn, you can talk to
it, and the child's completion arrives as a message that starts a turn (pi-subagents
`docs/extension-api.md`, "Host session lifetime and completion wakes").

**The two gaps.** Both tempt an orchestrator to wait inside a tool call:

1. A slow command it runs itself. The check rule tells it to run the project's tests over ssh, and
   a long suite blocks the turn.
2. A Rex session started with `spawn-session`. Nothing comes back, so learning that it finished
   means polling.

**What the docs offer.**

- pi-subagents can run any command as an async run with status, logs, stop and the same completion
  wake: a command-runner agent, `runner.type: external-cli` (`docs/agents.md:64`). Local only, which
  is fine: the command can ssh. Its stdin is `<System instructions>…<Task>` then the task
  (`src/runs/shared/external-cli-runner.ts:33`), so the agent's command has to drop everything up
  to the `<Task>` line. Tried with a probe agent on 2026-12-10: the run was detached and its notice
  arrived on its own.
- Rex reports what a session's Pi is doing: `rex events -s SESSION --json` streams
  `terminal.program_status_changed` with the state (`working`, `done`, `blocked`, `error`), and
  `rex wait` returns when a block's process ends.
- The alternative, a tool in our own extension that spawns a process and calls
  `pi.sendMessage(…, { triggerTurn: true })` when it exits, is more code and loses its jobs on
  `/reload`. pi-subagents already keeps detached runs across reloads.

**Plan.**

- [ ] `agents/shell.md`: a command-runner agent that runs its task as a shell script on this machine.
      `subagent({ agent: "shell", task: "<command>", async: true })` returns at once, and the session
      is woken with the exit status and the output. It fails, without running anything, when the
      `<Task>` line is missing, so a change in pi-subagents' format shows up as an error.
- [ ] `bin/wait-session LABEL [-S HOST]`: follows `rex events` for that session and exits when its Pi
      reports `done`, `blocked` or `error`, or its process ends. Prints the state, its message and
      the last lines of the terminal. Run through the `shell` agent, it turns "a Rex session
      finished" into a wake.
- [ ] `spawn-session` says how to be told when the session finishes (start `wait-session` through
      `shell`), for the cases where the result matters after all.
- [ ] Rules, one new paragraph, "Stay answerable": never wait inside a turn (no sleep or poll loops,
      no `async: false`, no `bg_wait`); anything that takes more than about a minute runs as a child
      or through `shell`; then end the turn. The check rule changes with it: a quick check runs
      inline, a slow one through `shell`.
- [ ] Check on a real run: start a slow command and a Rex session, ask the orchestrator a question
      while both run, and see both wakes arrive.

## Next: any folder can be an orchestrator, here or on a server

An `orchestrator.json` is all a folder needs. Today the rules assume the projects live on a server.

- [ ] Local mode: `orchestrator.json` with no `ssh` means the projects are on this machine. The rules
      then say `machine: "local"`, run commands directly and use `worktree: true` for several writers
      in one repository. This is "locally for now" without editing every prompt.

## Waiting on a decision

- [ ] **One Claude account on this Mac.** A fish hook switches the account by folder
      (`m@charles.so` inside the Enrich Layer folder, gmail elsewhere). Which one stays?

## What was wrong

- **Context never reset.** Pi compacts when free context drops below `compaction.reserveTokens`
  (default 16k), which on 1M-context models is about 984k. Sessions read about 200k tokens per turn.
- **Output was never the cost.** It is about 600 tokens per turn. The cost is context read per turn
  times the number of turns, and every finished child wakes the orchestrator for another turn.
- **Every change was a chain of 2–4 cold children**: a standing order to delegate, a scout before
  every worker, a reviewer after every worker, a worker just to run `git worktree add`.
- **Two layers asked for a reviewer.** The prompt did, and pi-subagents marks every async `worker`
  run "independent review required" on its own (`src/runs/shared/acceptance.ts:91-100`).
- **Effort was inverted**: the worker on `low`, the reviewer on `high`.
- **Files contradicted each other**: PASS/FAIL vs BLOCK/OK, a reviewer told "no shell" and told to
  run tests, a `model: opus` line that outranked the role models.
- **The server's `~/.pi/agent/AGENTS.md` was a stale file** that still mandated the builder →
  verifier loop. It reached Pi sessions started directly on the server (Rex sessions, `worker_spawn`
  workers), not pi-subagents children, which do not load the global file.
- **Where the tokens went** (`docs/baseline-2026-12-09.md`): the Enrich Layer orchestrator folder
  and its children read 8.5 billion context tokens in 14 days, about 90% of everything on the Mac.

## Done

Shared config (`agents_dots` commits `82cb777`, `84eb94a`; pulled on the server):

- [x] Compaction at about 200k for Fable 5.2, Opus 5.5, Sonnet 5 and Sonnet 5.5
      (`compaction.modelOverrides`, `reserveTokens: 800000`), Mac and server.
- [x] Worker: thinking `medium`, and `acceptanceRole: false` so pi-subagents no longer infers a
      required review. Checked: an async worker run ends as `attested`.
- [x] Scout on Sonnet 5.5.
- [x] Reviewer: `bash` for checks, no edits, verdict PASS or FAIL (now shipped by this package).
      Trade-off: it no longer follows pi-subagents updates to its bundled `reviewer.md`.
- [x] `~/.agents/AGENTS.md`: model-split line removed. `~/.agents/pi/AGENTS.md` rewritten.
      `builder.md` and `verifier.md` moved to `pi/disabled/agents/`.
- [x] Server `~/.pi/agent/AGENTS.md` is now a link to the shared file (old one kept as
      `AGENTS.md.bak-loop`; the server's earlier local edits are in `git stash`).
- [x] `spawn-session` takes `-S HOST`, so a session can start on the server. Checked.
- [x] `work-locally` matches the new checks and the new fan-out arguments.
- [x] These settings live in `~/.agents/pi/settings.json`, the source `install.sh` generates from.

This package (`pi-orchestrator`, renamed from pi-rex-workers on 2026-12-10):

- [x] A Pi package, installed for the user on the Mac and the server from
      `git:github.com/CharlesSOo/pi-orchestrator`. No area folders in the repo any more.
- [x] The rules are added to the system prompt in any folder with an `orchestrator.json`. Only the
      Enrich Layer orchestrator folder has one now; the SC and CL folders are plain folders again. Checked: rules present in an
      orchestrator folder, absent elsewhere.
- [x] The rules: goal and reasons first, four routes (here, one worker, fan-out, a Rex session), a
      brief format, the check run by the orchestrator over ssh, reviewer only for projects with
      nothing to run or changes expensive to undo. No scout step. Checked: a project question in the
      SC folder was answered with one ssh call, 2 turns, no child.
- [x] The orchestrator keeps the run on the todo list when `todo_write` is installed, so the steps
      are visible.
- [x] The package ships the reviewer agent, `spawn-session` (Pi only, `-S HOST` for a server),
      `work-locally`, the `rex-session` extension, `bin/usage-report` and `bin/close-child-tabs`.
      Checked: the reviewer resolves from the package locally.
- [x] `fan-out.js`: concurrency cap in code (3), one retry on the two transient launch errors, an
      empty reply counts as failed, a child's `ok: false` is respected, long replies cut to head and
      tail with the `runId`. Checked locally.
- [x] The Rex worker tools are removed; the last version is the tag `rex-workers-final`.

Also on 2026-12-10: Herdr removed from the Mac and the personal server account (binaries, units,
config, the `hr`/`hw`/`hpaste` functions, the Claude Code and opencode hooks). The Mac copies are in
the Trash under `herdr-removed-20261210`. The root-owned `cloudflared-herdr` tunnel service on the
server is stopped and its unit and env file are in `/root/herdr-removed-20261210`; the
`enterworld.smol.capital` hostname and its Access app still exist in Cloudflare.

Also removed: `builder.md` and `verifier.md` for good (pi-subagents scans `~/.agents/**/*.md`, so
the `pi/disabled/agents/` folder had left them discoverable), the Enrich Layer machine and
`ancestorConfigRoots` from the personal Pi config, and seven old `.bak` files (in the Trash under
`config-cleanup-20261210`).

Enrich Layer (done from a session in that workspace; full report in `/tmp/el-setup-report.md`, and
the numbers under that area's own agent directory):

- [x] Its own Pi config directory, selected by folder through the fish hook that already selects
      its Claude account, with a matching Rex resume rule. Six packages instead of nine.
- [x] No dependency on this repo any more: its prompt, skill, fan-out copy and scripts live in its
      workspace, and it moved from the Rex worker tools to pi-subagents.
- [x] Compaction at about 200k in that config and on the `el` server account.
- [x] Its orchestrator prompt rewritten along the same lines, approval rules kept word for word.
- Changed outside that workspace, with backups beside each file: `~/.config/fish/config.fish` and
  `~/.config/rex/init.lua`.

## Decided against, with the reason

- **A clock extension** (elapsed time on every message). The orchestrator ends its turn after it
  launches children, so it is not pacing anything a clock would change. The prompts carry the one
  sentence the Opus 5.5 docs give for this case. Revisit if a session ever runs children in a loop.
- **A task-folder convention or shared database.** pi-subagents already saves each child's reply as
  a file and returns a `runId`; fan-out now keeps long replies out of the orchestrator's context.
  A database pays off at FLT scale, not at 1–10 children.
- **The runtime `gate` option.** It runs the command on the machine the parent runs on, which is the
  Mac, not the server. The orchestrator runs the check over ssh instead.
- **A separate Pi config directory for client work.** One client, six sessions in two weeks. The
  boundary that matters is credentials on the server (below).
- **Moving tab cleanup into code.** It would need to know that no child is waiting on input, and
  closing a tab ends its Pi.
- **An effort sweep.** There is no fixed task set to run it on. The levels are the documented
  starting points; `usage-report` shows the effect over a week.

## Left from the earlier rounds

- [ ] **Enrich Layer round 3 is still running** in the Rex session `enrich-own-pi-setup`: the company
      CLIs on PATH only inside that folder, old CLI releases cleared, skills from packages instead of
      symlinks, the two failing MCP servers, the server account's skills, company checkouts under
      `~/Code`, and the session-log import. Its report goes to `/tmp/enrich-setup-report-3.md`.
      After it: move the personal-side copies of that area's session logs to the Trash.
- [ ] **Server check after 08:00 UTC.** The server's Claude login hit its weekly limit on 2026-12-09,
      so no server child could be run from either area. Launch one worker and one reviewer on
      `allthings` from the SC folder: the worker should resolve `medium`, the reviewer should have
      `bash` and answer PASS or FAIL (it now comes from the package installed on the server).
- [ ] **After that check passes:** delete the frozen checkout `~/Code/pi-rex-workers` on the Mac. It
      is only the Enrich Layer rollback path now.
- [ ] **Client send credentials (needs your decision).** `hjcloseouts_email/.env` on the server holds
      the Klaviyo key and list IDs, so any worker with a shell there can send to customers; the rule
      against it is prompt-only. Suggested: agents build the campaign, and the send step runs from a
      script whose key only your own shell has.
- [ ] **`install.sh` drift that predates this work**: the source lists three packages
      (`ponytail`, `pi-plan-mode`, `rpiv-todo`) the live settings do not have, and lacks the
      `antigravity/gemini-*` model pattern. Running `install.sh` today would bring the packages back.
- [ ] **Re-measure on 2026-12-16**: `bin/usage-report 7` here and with `allthings-dev`, against
      `docs/baseline-2026-12-09.md`. Watch `ctx/turn` and spawns per session.
- [ ] Retest the fan-out limit of 3 when the server is idle (`docs/PLAN.md`, phase 2b).
