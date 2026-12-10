---
name: work-locally
description: Keep a task on the machine this session runs on instead of sending it to the server. Use when the user says "do this local", "work this locally", "run it local", "keep this on the Mac", "local sessions", or asks for local workers or tabs. Also covers going back ("on the server again").
---

# Work locally

"Local" is the machine this session runs on, normally the Mac. When the user says to do something
local, the work happens here: files on this disk, commands in this shell, and any extra agents in
tabs of this Rex session. Nothing for the task is sent to the server.

It holds for the task the user named, or for the rest of the session if they said "this session",
until they say otherwise ("back on the server", "send that one to the server").

## What changes

- **Do the work in this session** when one agent is enough. Local does not mean delegate.
- **No server children and no ssh to the server for the task.** This overrides an orchestrator
  folder's default of sending project work to its server. Reading something from the server that
  the task needs (a log, a database) is still fine; say that you did.
- **Extra agents run here**, as below.

## Check the local copy first

Projects normally live on the server; the copy on this machine can be old. Before changing a
project locally, run `git fetch` and `git status -sb` in it. If it is behind, or the folder is
missing, tell the user and ask whether to pull, before editing anything. Do not copy files from the
server yourself to catch up.

## Extra agents, locally

Pick by what the user needs:

| Need | Use |
|---|---|
| One helper whose result comes back to you, visible in its own tab | `subagent` with `options: { machine: "local", context: "fresh" }`, `async: true`, `cwd` a path on this machine |
| Several helpers at once, each in its own tab (up to 10) | the fan-out workflow below with `machine: "local"` |
| Several writers in one repository at once | `subagent` with `worktree: true` and no `machine` (background children, shown in the fleet view, not in tabs) |
| A separate task the user will drive, nothing comes back | the `spawn-session` skill |

Fan-out, when the task splits into parts that do not wait on each other. The workflow is
`workflows/fan-out.js` in this package, two folders above this skill's directory; pass its absolute
path:

```js
subagent({
  workflow: "<package>/workflows/fan-out.js",
  args: { tasks: [{ key: "short-name", agent: "worker", task: "<full brief>", cwd: "<path on this machine>" }] },
  async: true,
  options: { machine: "local", context: "fresh" }
})
```

It runs 3 children at a time (`args.concurrency` changes that), keeps going when one fails, and
returns a row per task with its reply or error.

Rules for `machine: "local"`:

- The tab opens in the background of this Rex session, labelled `subagent-<run id>`. A finished
  child's tab stays open with an idle Pi. When the run is over and no child is still working,
  close them: `<package>/bin/close-child-tabs`.
- Fresh context only, native Pi only, and the child cannot start children of its own. Write the
  task as a full brief: goal, done condition, facts and files, constraints, what to report.
- It makes no worktrees. Two children must not write in the same folder: give them different
  folders, run them one after another, or use the worktree row above.
- It needs this Pi to run inside Rex. If the launch says `REX_SESSION is not set`, the
  `rex-session` extension did not load: tell the user, and fall back to the worktree row only if
  they agree.

The same checks apply as on the server: a `worker` owns a change through to passing tests, and a
separate `reviewer` is for work with nothing to run or that would be expensive to undo.

## Report

Say in one line that the task ran locally, and where anything it produced now lives. If it
changed a project that also lives on the server, say that the server copy does not have the
change yet and name the commit or branch to pull.
