# pi-orchestrator

A Pi package that turns a folder into an orchestrator: a Pi session you talk to, which hands project
work to pi-subagents children and Rex sessions on a server, using the fewest agents and turns that
get the work done.

It needs [pi-subagents](https://github.com/nicobailon/pi-subagents) and Rex.

## What it does

A Pi started in an orchestrator folder gets these rules in its system prompt. It answers questions
itself and picks the lightest route for project work:

| Route | When |
|---|---|
| Here, over ssh | questions, and anything a few commands settle |
| One `worker` child on the server | a change whose result the conversation needs |
| The fan-out workflow | parts that do not wait on each other |
| A Rex session on the server | long or independent work you want to watch or steer |

A worker owns a change from reading the code to passing tests. The orchestrator then runs the
project's own test or build command itself; a separate `reviewer` is for projects with nothing to
run and for changes that are expensive to undo. With the `todo_write` tool installed, it keeps the
run's steps on the todo list.

Why it is shaped this way is in `TODO.md` and `docs/`: what this setup costs is the context read per
turn, times the number of turns, and every child that finishes is another turn.

## Install

Install it for the user, on every machine where an orchestrator or its children run. Children
resolve their agents on the machine they run on, so the server needs the package too.

```sh
pi install git:github.com/CharlesSOo/pi-orchestrator
```

Then add to `subagents` in the settings of each of those machines:

```json
"machines": { "allthings": { "rex": { "ssh": "allthings-dev" }, "cwd": "/home/charles/Code" } },
"agentOverrides": {
  "worker":   { "model": "claude-bridge/claude-opus-5-5", "thinking": "medium", "acceptanceRole": false },
  "reviewer": { "model": "claude-bridge/claude-opus-5-5", "thinking": "high" },
  "scout":    { "model": "claude-bridge/claude-sonnet-5-5", "thinking": "low" }
}
```

`acceptanceRole: false` matters: without it pi-subagents marks every async worker run "independent
review required", which asks for the reviewer this package makes optional. Set `compaction` for
1M-context models as well, or sessions grow to the full window before they compact:

```json
"compaction": { "modelOverrides": { "claude-bridge/claude-opus-5-5": { "reserveTokens": 800000 } } }
```

## Make a folder an orchestrator

Put two files in it and start Pi there.

`orchestrator.json`, where this area's project work runs:

```json
{ "machine": "allthings", "ssh": "allthings-dev", "root": "/home/charles/Code",
  "projects": { "acme": "acme_email" } }
```

- `machine`: the pi-subagents machine, which is also the Rex host label (`rex hosts`).
- `ssh`: the ssh host for commands the orchestrator runs itself.
- `root`: the folder that holds the projects on that machine.
- `projects`: project name to folder under `root`. When present, only these folders are projects;
  leave it out and any folder under `root` is one.

`AGENTS.md`, who this orchestrator is and what it must never do. Nothing about how work gets done;
that comes from the package:

```markdown
# CL: client work

This session is the front desk for client work. Each client is one project.

- Keep each client's work, files and credentials apart from other clients and from personal work.
- Anything a client's customers will see needs my OK first, every time.
```

Folders without an `orchestrator.json` are unaffected, apart from the skills and the agent below.

An orchestrator rarely needs every skill installed for its area, and each one costs tokens on every
turn. To list only some, set `skills` in the folder's `.pi/settings.json` to `"!*"` followed by one
`"+skills/<name>"` per skill to keep (this form filters skill folders Pi discovers; a packaged
skill is filtered on its package entry instead).

## What is in the package

```
extensions/orchestrator.ts   adds the rules to the system prompt in an orchestrator folder
extensions/rex-session.ts    sets REX_SESSION, which machine: "local" children need
rules/orchestrator.md        the rules text; {{placeholders}} are filled from orchestrator.json
src/rules.ts                 config parsing and rendering (tests/rules.test.ts)
agents/reviewer.md           the reviewer: may run checks with bash, edits nothing, answers PASS or FAIL
agents/shell.md              runs a command in the background and wakes the session with the result
skills/spawn-session/        start a fresh Pi in its own Rex session, here or with -S HOST on a server
skills/work-locally/         "do this local": keep a task on this machine
workflows/fan-out.js         several children at once: 3 at a time, one retry on a transient launch
                             failure, a row per task, long replies cut short
bin/wait-session             waits for a Rex session's Pi to finish and brings its report file back
rex/wait-session.lua         the Rex side of that: follows the session's Program Status events
bin/close-child-tabs         closes the idle tabs finished children leave open
bin/usage-report             token use per session folder, here or on another machine
```

## Measuring

```sh
bin/usage-report 7                  # this machine, last 7 days
bin/usage-report 7 allthings-dev    # another machine
```

`ctx/turn` times `turns` is what uses up the weekly window. `docs/baseline-2026-12-09.md` has the
numbers from before these rules.

## Develop

`bun install`, then `bun test` and `bun run typecheck`. Pi loads the copy it cloned, not this
checkout: push, then `pi update --extensions` on each machine. To try a checkout directly,
`pi -e /path/to/pi-orchestrator`.

The Rex worker tools this repository used to hold are at the tag `rex-workers-final`.
