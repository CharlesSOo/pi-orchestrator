# Changelog

## [2.0.0] - 2026-12-10

One orchestrator, decided by the model.

- `orchestrator.json` now lists `places` (each with a `root`, and an `ssh` host and a `note` when
  useful) instead of one `machine`. The old shape is an error.
- The rules give the places and the ways to get work done (itself, a subagent, a sub-session) as
  facts and leave both choices to the model. There is no rule that work happens on a server.
- Sub-sessions come from pi-rex-subsession, now a dependency, switched on in orchestrator folders
  only.
- Removed: the `spawn-session` and `work-locally` skills and `bin/wait-session`, which the
  sub-session plugin and the new rules replace.

## [1.1.0] - 2026-12-10

The orchestrator never waits inside a turn.

- `shell` agent: runs a command in the background and wakes the session with its output and exit
  status.
- `bin/wait-session` and `rex/wait-session.lua`: wait for a Rex session's Pi to finish or get stuck,
  copy its report file into the orchestrator's session folder, and print the state and the path.
- `spawn-session` asks the new session for a report file and prints the wait command.
- Rules: "Stay answerable", and results live in files.

## [1.0.0] - 2026-12-10

First release as a Pi package, renamed from pi-rex-workers.

- Orchestrator rules are added to the system prompt in any folder with an `orchestrator.json`.
  The folder's `AGENTS.md` keeps only who the orchestrator is and its boundaries.
- Ships the reviewer agent (PASS or FAIL, may run checks), the `spawn-session` and `work-locally`
  skills, the fan-out workflow, `close-child-tabs` and `usage-report`.
- With `todo_write` installed, the orchestrator keeps the run on the todo list.
- Removed: the Rex worker tools (`worker_spawn` and the rest), kept at the tag `rex-workers-final`.
