# pi-orchestrator

A Pi package that turns a folder into an orchestrator: a Pi session you talk to, which gets project
work done itself, through subagents, or through sub-sessions, and stays free to talk while they
work.

It needs [pi-subagents](https://github.com/nicobailon/pi-subagents) and Rex. Sub-sessions come from
[pi-rex-subsession](https://github.com/CharlesSOo/pi-rex-subsession), which this package depends on
and switches on in orchestrator folders only.

## What it does

A Pi started in an orchestrator folder gets these rules in its system prompt, and the `subsession`
tool. The rules give it facts and leave the decisions to it:

- **Places.** Where work can happen (this machine, each server) and where their projects are. It
  chooses from where the repository lives, what only this machine can do, and what you say.
- **Ways to get work done.** Do it itself; a subagent, narrow, whose result comes back; or a
  sub-session, a full Pi in its own Rex session that you can open and watch. None is required.
- **Stay answerable.** It never waits inside a turn. Anything slow runs as a child or a background
  command, and it is woken when that finishes.
- **Checking.** It runs the project's own test or build command itself after a worker reports; a
  separate `reviewer` is for projects with nothing to run and for changes expensive to undo.
- **Results live in files**, not in its context.

With the `todo_write` tool installed, it keeps the run's steps on the todo list.

## Install

Install it for the user, on every machine where an orchestrator or its subagents run. A subagent
resolves its agent on the machine it runs on, so a server needs the package for the reviewer.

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

`orchestrator.json`, the places work can happen:

```json
{
  "places": {
    "local": { "root": "/Users/me/code", "note": "Has the browser for visual checks" },
    "allthings": { "root": "/home/charles/Code", "ssh": "allthings-dev" }
  }
}
```

- A key is the name the orchestrator passes as `machine`: a pi-subagents machine and Rex host
  label. `local` is this machine.
- `root`: the folder that holds the projects there.
- `ssh`: the ssh host for quick commands the orchestrator runs there itself. Not for `local`.
- `note`: anything else that bears on choosing the place, in a sentence.

`AGENTS.md`, who this orchestrator is and what it must never do. Nothing about how work gets done;
that comes from the package:

```markdown
# Front desk for client work

- Keep each client's work, files and credentials apart from other clients.
- Anything a client's customers will see needs my OK first, every time.
```

Folders without an `orchestrator.json` are unaffected, apart from the agents below.

An orchestrator rarely needs every skill installed for its area, and each one costs tokens on every
turn. To list only some, set `skills` in the folder's `.pi/settings.json` to `"!*"` followed by one
`"+skills/<name>"` per skill to keep (this form filters skill folders Pi discovers; a packaged
skill is filtered on its package entry instead).

## What is in the package

```
extensions/orchestrator.ts   in an orchestrator folder: adds the rules, switches on sub-sessions
extensions/rex-session.ts    sets REX_SESSION, which machine: "local" subagents need
rules/orchestrator.md        the rules text; {{placeholders}} are filled from orchestrator.json
src/rules.ts                 config parsing and rendering (tests/rules.test.ts)
agents/reviewer.md           the reviewer: may run checks with bash, edits nothing, answers PASS or FAIL
agents/shell.md              runs a command in the background and wakes the session with the result
workflows/fan-out.js         several subagents at once: 3 at a time, one retry on a transient launch
                             failure, a row per task, long replies cut short
bin/close-child-tabs         closes the idle tabs finished subagents leave open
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
