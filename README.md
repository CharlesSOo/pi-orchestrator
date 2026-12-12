# pi-orchestrator

Makes a [Pi](https://pi.dev) session an orchestrator: it does not build. It plans, hands the work
to workers you can watch in Rex, waits for them to report back, reviews what they report, and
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

There is no second package for the agents it starts. A subagent on another machine needs pi-subagents there, and this package for the
`reviewer`, because a subagent looks up its agent on the machine it runs on. Installing the package
on every machine is safe: how a session was started decides what it is, not where it runs.

## What you get

| | |
|---|---|
| Rules | A section in the system prompt that says how an orchestrator works. See below. |
| `reviewer` agent | May run checks, edits nothing, answers PASS or FAIL. |
| `shell` agent | Runs a command in the background and wakes the session with its output and exit status. |
| `fan-out` workflow | Several subagents at once: 3 at a time, one retry on a launch that failed for a passing reason, a row per task. |
| Scripts | `bin/usage-report` (tokens per session folder) and `bin/close-child-tabs` (idle tabs that finished subagents leave). |

## The rules

They give the model facts and leave most decisions to it: no scout before a worker, no reviewer
after one, no rule that work happens on a server. One thing is fixed: the orchestrator does not
build.

- **Places.** The machines work can run on, and where their projects are. The model picks one from
  where the repository lives and is current, what only this machine can do (a local browser, local
  files), and what you say. "Do it local" from you settles it.
- **What it costs.** Context read per turn, times the number of turns. Every agent starts cold and
  every one that finishes wakes the orchestrator, so it uses the fewest agents and turns that get
  the work done correctly.
- **Who does what.** The orchestrator plans, waits, reviews and passes things on. A worker makes
  every change to a project, without being asked for each time.
- **New information.** It goes to the worker that has the job: `steer` while it runs, `resume`
  once it has finished. A new worker is for a new job.
- **Starting a worker.** The brief is a markdown file under `briefs/` in the orchestrator folder.
  The worker is always started with `machine`, so it is a Pi of its own in a Rex tab: in the
  orchestrator's session for `local`, in the `subagents` session of Rex on another machine.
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

## Places

Places are not configured here. The orchestrator is told about this machine and about every machine
pi-subagents already knows, from `subagents.machines` in Pi's settings:

```json
"subagents": {
  "machines": {
    "box": { "rex": { "ssh": "box-dev" }, "cwd": "/home/me/code" }
  }
}
```

Name each machine after its Rex host label (`rex hosts`), so one name works for a subagent's
`machine` and for `rex -S`. With no machines set, everything runs on this machine.

## Settings worth having

In `subagents` in Pi's settings, on each machine:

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
`~/.pi/agent/extensions/subagent/config.json` on the machine the orchestrator runs on. `control`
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
your `AGENTS.md`, along with any fact about your machines that bears on where work goes:

```markdown
- The laptop has the browser; anything visual is checked there.
- Anything a customer will see needs my OK first, every time.
```

## What is in the package

```
extensions/orchestrator.ts   adds the rules to the system prompt
extensions/rex-session.ts    sets REX_SESSION, which machine: "local" subagents need
rules/orchestrator.md        the rules text
src/rules.ts                 rendering the rules (tests/rules.test.ts)
agents/reviewer.md           the reviewer
agents/shell.md              the background command runner
workflows/fan-out.js         several subagents at once
bin/close-child-tabs         closes the idle tabs finished subagents leave open
bin/usage-report             token use per session folder, here or on another machine
```

## Measuring

```sh
bin/usage-report 7             # this machine, last 7 days
bin/usage-report 7 box-dev     # another machine, by ssh host
```

`ctx/turn` times `turns` is what uses up a usage window.

## Status

Version 2.1.0. Built and tried: the rules, a worker on another machine started in the background
while the orchestrator stayed free, the
reviewer, the `shell` agent, fan-out.

Not built yet:

- **No config file, no special folder.** Today the rules and the tool are added only in a folder
  that has an `orchestrator.json`, and that file lists the places. It goes away: the package is on
  wherever it is installed, off inside the agents it starts, and reads places from pi-subagents'
  machines.
- **A measured before and after.** Token use is measured (`bin/usage-report`). There is no set of
  tasks with a pass or fail yet, so nothing shows what the rules change: the outcome, the turns,
  or how often agents get started.
- **Time and trouble.** The orchestrator is not told how long an agent ran, and briefs do not ask
  an agent what got in its way.
- **Closing finished tabs** is asked of the model today. A Rex script will do it.
- **Public.** The repository is private, and it holds working notes (`TODO.md`, `docs/`) that are
  not part of the package.

## Develop

`bun install`, then `bun test` and `bun run typecheck`. Pi loads the copy it cloned, not this
checkout: push, then `pi update --extensions` on each machine. To try a checkout directly,
`pi -e /path/to/pi-orchestrator`.

The Rex worker tools this repository used to hold are at the tag `rex-workers-final`.
