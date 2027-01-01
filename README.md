# pi-orchestrator

Makes a [Pi](https://pi.dev) session an orchestrator: it does not build. It plans, hands the work
to workers you can watch in Rex on the same machine, waits for them to report back, reviews what they report, and
writes new information to their sessions. It stays free to talk meanwhile.

It needs [pi-subagents](https://github.com/nicobailon/pi-subagents) and
[Rex](https://www.superlogical.com/rex).

> **Read this first.** This README describes the package as it is meant to be. What is not built
> yet is listed under [Status](#status).

## Install

```sh
pi install git:github.com/CharlesSOo/pi-orchestrator
```

That is all. There is no config file and no special folder: the Pi you start is an orchestrator.
The agents it starts are not. Inside a subagent the package adds no rules, so work is not handed
on a second time.

There is no second package for the agents it starts: they run on the same machine and find the
`reviewer` and `shell` agents in this package.

## What you get

| | |
|---|---|
| Rules | A section in the system prompt that says how an orchestrator works. See below. |
| `reviewer` agent | May run checks, edits nothing, answers PASS or FAIL. |
| `shell` agent | Runs a command in the background and wakes the session with its output and exit status. |
| `fan-out` workflow | Several subagents at once: 3 at a time, one retry on a launch that failed for a passing reason, a row per task. |
| Scripts | `bin/usage-report` (tokens per session folder), `bin/worker-timing` (where a worker's time went) and `bin/close-child-tabs` (tabs of finished subagents; running ones stay). |
| Timing notices | A `timing:` line on each finished worker's report, and a notice when a worker's command runs long without output. See [Measuring](#measuring). |

## The rules

They give the model facts and leave most decisions to it: no scout before a worker, no reviewer
after one. Two things are fixed: the orchestrator does not build, and everything runs on this
machine.

- **This machine.** Every agent, worker and Rex session runs on the machine the orchestrator is on,
  never on another host. The rules say which folder holds the projects.
- **What it costs.** Context read per turn, times the number of turns. Every agent starts cold and
  every one that finishes wakes the orchestrator, so it uses the fewest agents and turns that get
  the work done correctly.
- **Who does what.** The orchestrator plans, waits, reviews and passes things on. A worker makes
  every change to a project, without being asked for each time.
- **New information.** It goes to the worker that has the job: `steer` while it runs, `resume`
  once it has finished. A new worker is for a new job.
- **Starting a worker.** The brief is a markdown file under `briefs/` in the orchestrator folder.
  The worker is always started with `machine: "local"`, so it is a Pi of its own in a new tab of
  the shared Rex session "Agent sessions" (created when missing). The orchestrator's own Rex
  session holds only the orchestrator.
- **The Rex sidebar.** When Pi starts in an orchestrator folder, it adds the Rex sessions
  "Orchestrator Workspace" and "Agent sessions" if they are missing, "Agent sessions" collapsed.
  Sessions that already exist are never renamed, moved or collapsed. `/rex-sidebar` does the same.
- **Which model.** No `model` on the call, so each agent runs on the model in Pi's settings. A
  model you name is used for that job only and does not carry over.
- **Questions and reports.** A worker with a question asks with `contact_supervisor` and waits,
  still running; the orchestrator answers with `subagent_supervisor`, or asks you first when the
  answer needs your approval. When a worker finishes, the orchestrator is woken and tells you the
  outcome in a line or two.
- **A Rex session you can open** and type into, only when you ask for one: the model starts it
  with Rex's own skill and does not track it.
- **Stay answerable.** A message you type reaches the model only between tool calls, so it never
  waits inside a turn. Anything slow runs as an agent or as a background command, and it is woken
  when that ends.
- **Briefs.** An agent knows only its brief: goal, done condition, facts and files, constraints.
- **Checking.** It runs the project's own test or build command itself after a worker reports, and
  that result decides. A separate `reviewer` is for projects with nothing to run and for changes
  that are expensive to undo.
- **Results are files.** A subagent's reply is saved under the orchestrator's session
  folder. It gets the path and opens the file when it needs the detail.

With a `todo_write` tool installed, it also keeps the run's steps on the todo list.

The text is `rules/orchestrator.md`.

## orchestrator.json

A folder with an `orchestrator.json` is an orchestrator folder. It says where the projects are on
this machine, plus an optional note on anything else that bears on the work:

```json
{ "root": "/home/me/code", "note": "Has headless Chrome via the chrome MCP." }
```

`longCommandSeconds` (default 180, `0` for off) is how long a worker's command may run without output
before the orchestrator is told.

The old `places` form, which listed other machines, is rejected with a message saying so.

## Settings worth having

In `subagents` in Pi's settings:

```json
"agentOverrides": {
  "worker":   { "thinking": "medium", "acceptanceRole": false },
  "reviewer": { "thinking": "high" },
  "scout":    { "thinking": "low" }
}
```

`acceptanceRole: false` matters: without it pi-subagents marks every async worker run "independent
review required", which asks for the reviewer these rules make optional. Give each role a `model`
there too if it should differ from the session's.

A worker has no time limit here, because a build can take hours. pi-subagents stops a run after 30
minutes by default and has no "off", so set its largest deadline (24.8 days) in
`~/.pi/agent/extensions/subagent/config.json`. `control`
is the check that replaces the deadline: the orchestrator is told when a worker has been quiet for
`needsAttentionAfterMs`.

```json
{ "timeoutMs": 2147483647, "control": { "needsAttentionAfterMs": 900000, "activeNoticeAfterMs": 3600000 } }
```

For models with a 1M context, set compaction, or sessions grow to the full window before they
compact and every turn reads all of it:

```json
"compaction": { "modelOverrides": { "<provider>/<model>": { "reserveTokens": 800000 } } }
```

## Your own instructions

The package says how work gets done. Who this orchestrator is and what it must never do belong in
your `AGENTS.md`:

```markdown
- Anything a customer will see needs my OK first, every time.
```

## What is in the package

```
extensions/orchestrator.ts   adds the rules to the system prompt
extensions/rex-session.ts    points REX_SESSION at "Agent sessions", where machine: "local" subagents open,
                             and sets up the sidebar (tests/rex-session.test.ts)
extensions/worker-timing.ts  the timing line and the long-command notice (tests/worker-timing.test.ts)
rules/orchestrator.md        the rules text
src/rules.ts                 rendering the rules (tests/rules.test.ts)
src/worker-timing.ts         splitting a worker's time, and spotting a silent command
src/worker-runs.ts           reading pi-subagents' run files
agents/reviewer.md           the reviewer
agents/shell.md              the background command runner
workflows/fan-out.js         several subagents at once
bin/close-child-tabs         closes the subagent-* tabs of finished runs in "Agent sessions"
bin/usage-report             token use per session folder on this machine
bin/worker-timing            where a worker's time went
```

## Measuring

```sh
bin/usage-report 7             # last 7 days
```

`ctx/turn` times `turns` is what uses up a usage window.

```sh
bin/worker-timing <run id>     # or a session.jsonl; --since <iso time> for a later part
```

It prints model time, tool time by kind (browser, tests, ssh, wait, other), idle time and the three
slowest commands. The kind is a guess from the command's text. Tool calls sent together count once.

The orchestrator gets the same in one line with each finished worker's report. It is also woken when
a worker's command has had no output for `longCommandSeconds`, once per command. The check runs every
15 seconds inside the orchestrator's Pi, for the runs that session started. Output counts when Pi
sees it, so a command piped into `tail` is silent until it ends.

## Status

Version 3.0.0. Built and tried: the rules, a worker started in the background while the
orchestrator stayed free, the reviewer, the `shell` agent, fan-out. Everything runs on one machine.

Not built yet:

- **No config file, no special folder.** Today the rules and the tool are added only in a folder
  that has an `orchestrator.json`, and that file says where the projects are. It goes away: the
  package is on wherever it is installed and off inside the agents it starts.
- **A measured before and after.** Token use is measured (`bin/usage-report`). There is no set of
  tasks with a pass or fail yet, so nothing shows what the rules change: the outcome, the turns,
  or how often agents get started.
- **Trouble.** Briefs do not ask an agent what got in its way.
- **Closing finished tabs** is asked of the model today. A Rex script will do it.
- **Public.** The repository is private, and it holds working notes (`TODO.md`, `docs/`) that are
  not part of the package.

## Develop

`bun install`, then `bun test` and `bun run typecheck`. Pi loads the copy it cloned, not this
checkout: push, then `pi update --extensions`. To try a checkout directly,
`pi -e /path/to/pi-orchestrator`.

The Rex worker tools this repository used to hold are at the tag `rex-workers-final`.
