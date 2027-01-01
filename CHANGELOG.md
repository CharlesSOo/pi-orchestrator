# Changelog

## [3.7.1] - 2027-01-01

- The long-command notice comes after 180 seconds without output, not 60: builds, test suites and
  installs often take longer than a minute. It is worded as information: `worker "X" (run <id>): a
  command has run 3m05s with no output: <start of the command>`.
- The live-iteration rule no longer limits commands to about a minute. Long checks are split where
  they can be, and the orchestrator is told when a command is silent for more than three minutes.

## [3.7.0] - 2027-01-01

- Each finished worker's report now ends with a line on where its time went, such as
  `timing: 8m54s model · 23m43s tools (browser 19m07s, ssh 4m28s, tests 7s) · slowest 6m08s`.
- The orchestrator is woken, once per command, when a worker's command has run for 60 seconds without
  output: which worker, how long, and the start of the command. `longCommandSeconds` in
  `orchestrator.json` changes the limit; `0` turns it off.
- New `bin/worker-timing <run id | session.jsonl> [--since <iso time>]` prints the full breakdown with
  the three slowest commands. The live-iteration rule points at it.

## [3.6.0] - 2027-01-01

- New rule, "Live iteration": while you watch the result and send small changes one after another,
  each steer asks only for the change, the cheapest check that it still loads or builds, and a
  commit. Browser checks, screenshots and full test runs wait for a checkpoint or the end of the
  session. Measured on a real session, five small changes took 32 minutes, 15 of them in silent
  browser checks nobody needed. "Checking" now says it is for a finished job.
- In live iteration, no worker command runs for more than about a minute without output, and
  changes that touch different files go to separate workers in their own worktrees.

## [3.5.0] - 2026-12-21

- The orchestrator closes a worker's tab once it has reported the outcome, with
  `subagent_dismiss`; the run stays resumable. Idle tabs each held a Pi in memory, and on a busy
  machine they piled up into gigabytes.
- `bin/close-child-tabs` closes only tabs whose run has finished (from pi-subagents' pane journal
  and run status) and leaves running, queued and paused workers open, closes a tab with several
  panes once, and treats a tab that is already gone as closed. New `--dry-run` lists what it would
  close with each transcript. Every closed tab is logged with the command that reopens it,
  `cd <cwd> && pi --session <file>`, to `~/.pi/agent/pi-orchestrator/closed-tabs.log`.

## [3.4.1] - 2026-12-18

- The Rex sidebar setup no longer renames, moves or collapses existing sessions. When Pi starts in
  an orchestrator folder it only adds "Orchestrator Workspace" and "Agent sessions" if they are
  missing, and collapses "Agent sessions" in each connected Rex app when it creates it. The marker
  file is gone: there is nothing to do once both exist. `/rex-sidebar` does the same on demand.

## [3.4.0] - 2026-12-18

- `rex-session.ts` sets up the Rex sidebar the first time Pi starts in an orchestrator folder on a
  machine: the orchestrator's session is labelled "Orchestrator Workspace" and moved to the top,
  "Agent sessions" goes right under it, and every connected Rex app shows "Agent sessions"
  collapsed. A marker file (`~/.pi/agent/pi-orchestrator/rex-sidebar-set-up`) keeps it to once.
  Each step is best effort; an older Rex or app skips it.
- New command `/rex-sidebar` does the same setup again on demand.

## [3.3.1] - 2026-12-18

- `rex-session.ts` replaces a `REX_SESSION` that is only the pane's own session (what 3.1 and
  earlier set), so `/reload` in a running orchestrator moves new workers to "Agent sessions".

## [3.3.0] - 2026-12-18

A worker asks instead of stopping, and every finish is reported.

- New rule, **Questions from a worker**: a worker that needs a decision asks with
  `contact_supervisor` (`need_decision`) and waits, still running. The orchestrator answers with
  `subagent_supervisor` from what it knows, or asks the user first when the answer needs approval
  or a fact only they have. Before this no worker used `contact_supervisor`; a question ended the
  run and came back looking like a finish, and the answer needed a `resume`.
- Briefs now tell the worker this, and that its final report is for done or failed only.
- New rule, **Reporting to me**: on every finish the orchestrator gives the outcome in a line or two.

## [3.2.0] - 2026-12-18

Workers open in one shared Rex session, "Agent sessions", not in the orchestrator's session.

- `extensions/rex-session.ts` points `REX_SESSION` at the session labelled "Agent sessions"
  (the oldest one if there are several; created when there is none), falling back to the pane's
  own session if Rex cannot be asked. A `REX_SESSION` already set is kept. The orchestrator's
  `rex window rename` still renames its own tab, because it follows `REX_BLOCK`.
- `bin/close-child-tabs` works on "Agent sessions", so it also closes other orchestrators'
  `subagent-*` tabs; the rules say to run it only when asked and nothing is running.

## [3.1.1] - 2026-12-18

- **Which model** now says the orchestrator's own model is never passed on: it can change during
  a session, and workers stay on the model in settings unless the user names one for the job.

## [3.1.0] - 2026-12-18

A model named for one job stays with that job.

- New rule, **Which model**: the orchestrator leaves `model` out of a subagent call, so the
  agent runs on the model in `subagents.agentOverrides`. It passes `model` only when the user
  names one for that job, and does not carry it over to later jobs. Before this, one "use Fable"
  kept workers on Fable for days instead of the configured Opus.

## [3.0.0] - 2026-12-16

Everything runs on one machine. The `allthings` server is no longer used.

- The rules no longer list places or other machines. Every worker, scout, reviewer and Rex session
  starts on this machine: subagents with `machine: "local"`, Rex sessions never with `-S`. The
  `ssh`, `scp` and `rex forward open` advice and the per-machine quota rule are gone.
- `orchestrator.json` is now `{ "root", "note" }`. The old `places` form is rejected with a message.
- `bin/close-child-tabs` and `bin/usage-report` lost their ssh-host argument.
- `fan-out` no longer retries on the ssh socket error, which only a remote machine raised.

## [2.2.4] - 2026-12-15

Tabs are named after the work in them.

- A brief asks the worker to rename its Rex tab `subagent-<task>` as its first step. The prefix
  stays, so `close-child-tabs` still finds it.
- The orchestrator names its own tab after the job it has taken on.

## [2.2.3] - 2026-12-15

A worker checks its own change in a browser.

- With a browser MCP such as `chrome` (chrome-devtools-mcp) in a place, the worker that made a
  visible change checks it there and reports what it saw. The orchestrator does not drive the
  browser to check a worker's change, since every page snapshot stays in its context.
- A worker's job includes commits, pushes and merge requests.

## [2.2.2] - 2026-12-12

A worker has no time limit.

- A worker that was 30 minutes into a build, and active two seconds before, was stopped by
  pi-subagents' default run deadline. The rules now say running time is never a reason to stop a
  worker; a worker that has gone quiet is looked at once, and one that stopped early is resumed.
- `fan-out` gives each child pi-subagents' largest deadline (24.8 days); it has no "off".
- README: the `timeoutMs` setting that does the same for a single worker.

## [2.2.1] - 2026-12-12

- The orchestrator's job is spelled out as four things: plan, wait for workers to report back,
  review what they report, and pass new information on.
- New information, a follow-up or a failed check goes to the worker that has the job (`steer` while
  it runs, `resume` once it has finished), not to a new worker that starts cold.

## [2.2.0] - 2026-12-12

The orchestrator does not build.

- Every change to a project goes to a worker, without being asked for each time. The orchestrator
  holds the conversation, researches and writes the brief. Before, the rules left the choice to the
  model, and on Gemini it did whole tasks itself with nothing to watch.
- The brief is a markdown file under `briefs/` in the orchestrator folder; the worker is told to
  read it.
- A worker is always started with `machine`, `local` included, so it is a Pi of its own in a Rex
  tab. Without it a worker on this machine ran with no tab.
- The split is worded for any model: whatever file and command tools the model has (Gemini on the
  Antigravity bridge brings its own), `subagent` is the only way work reaches a project.
- `worktree: true` is no longer suggested; a second writer gets a `git worktree add` folder as `cwd`.

## [2.1.1] - 2026-12-11

- The rules say not to look in on a running agent: it reports when it is done.
- Two chores are no longer rules: retrying a failed launch (fan-out does it) and when to close
  finished tabs (the rules now only say what closes them).
- A fan-out reply that was cut names the call that returns the whole reply.

## [2.1.0] - 2026-12-10

Subagents only.

- Sub-sessions are gone: no `subsession` tool, no dependency on pi-rex-subsession. In four days of
  use the model started 247 subagents and 51 workflows against 8 sub-sessions, 7 of them tests, and
  it already steers and resumes subagents, which show as Rex tabs.
- For a session the user wants to open and type into, the rules point at Rex's own skill.
- Work in a repository on another machine goes to an agent started there, not `ssh` one command at
  a time; the project's check runs once, by whoever made the change.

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
