# Orchestrator improvements

Goal: less time and fewer tokens per task. State as of 2026-12-09.

Sources: [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/),
[Safely scaling multi-agent teams](https://claude.dev/blog/safely-scaling-multi-agent-teams-with-fable-5-2/),
[Dynamic workflows](https://claude.dev/blog/a-harness-for-every-task-dynamic-workflows-in-claude-code/),
the Opus 5, Opus 5.5 and Fable 5.2 prompting docs, and the claude-api skill's audits run in Pi
(`docs/audits/`).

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
- [x] Reviewer: user-level copy with `bash` for checks, no edits, verdict PASS or FAIL. Checked
      locally. Trade-off: it no longer follows pi-subagents updates to `reviewer.md`.
- [x] `~/.agents/AGENTS.md`: model-split line removed. `~/.agents/pi/AGENTS.md` rewritten.
      `builder.md` and `verifier.md` moved to `pi/disabled/agents/`.
- [x] Server `~/.pi/agent/AGENTS.md` is now a link to the shared file (old one kept as
      `AGENTS.md.bak-loop`; the server's earlier local edits are in `git stash`).
- [x] `spawn-session` takes `-S HOST`, so a session can start on the server. Checked.
- [x] `work-locally` matches the new checks and the new fan-out arguments.
- [x] These settings live in `~/.agents/pi/settings.json`, the source `install.sh` generates from.

This repo:

- [x] SC and CL prompts rewritten: goal and reasons first, four routes (here, one worker, fan-out,
      a Rex session), a brief format, the check run by the orchestrator over ssh, reviewer only for
      projects with nothing to run or changes expensive to undo. No scout step, no `todo_write`
      mandate. Checked: a project question in the SC folder was answered with one ssh call, 2 turns,
      no child.
- [x] `fan-out.js`: concurrency cap in code (3), one retry on the two transient launch errors, an
      empty reply counts as failed, a child's `ok: false` is respected, long replies cut to head and
      tail with the `runId`. Checked locally with two children.
- [x] `shared/bin/usage-report`, and the baseline in `docs/`.
- [x] SC and CL folders no longer load the empty `personal` package.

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

## Left

- [ ] **Server check after 08:00 UTC.** The server's Claude login hit its weekly limit on 2026-12-09,
      so no server child could be run from either area. Launch one worker on `allthings` from the SC
      folder and confirm it resolves `medium` and the new reviewer; launch one scout on the Enrich
      Layer machine from that area's orchestrator.
- [ ] **After that check passes**, in this order:
  - close the Enrich Layer Pi sessions still open on the old config, then run that area's
    `import-old-el-sessions` once;
  - retire the worker tools (next item); until then they are that area's rollback path;
  - drop the Enrich Layer machine from `~/.agents/pi/settings.mac.json`, the `ancestorConfigRoots`
    entry from `~/.pi/agent/mcp-adapter.json`, and the "Enrich Layer" section of the `work-locally`
    skill. Keep the boundary extension.
- [ ] **Client send credentials (needs your decision).** `hjcloseouts_email/.env` on the server holds
      the Klaviyo key and list IDs, so any worker with a shell there can send to customers; the rule
      against it is prompt-only. Suggested: agents build the campaign, and the send step runs from a
      script whose key only your own shell has.
- [ ] **Retire the worker tools**: delete `el/`,
      `shared/pi/extensions/`, `shared/rex/`, `tests/`, `package.json`, `tsconfig.json`, `bun.lock`.
- [ ] **`install.sh` drift that predates this work**: the source lists three packages
      (`ponytail`, `pi-plan-mode`, `rpiv-todo`) the live settings do not have, and lacks the
      `antigravity/gemini-*` model pattern. Running `install.sh` today would bring the packages back.
- [ ] **Re-measure on 2026-12-16**: `shared/bin/usage-report 7` here and on `allthings-dev`, against
      `docs/baseline-2026-12-09.md`. Watch `ctx/turn` and spawns per session.
- [ ] Retest the fan-out limit of 3 when the server is idle (`PLAN.md`, phase 2b).
