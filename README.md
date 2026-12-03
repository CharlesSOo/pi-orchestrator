# pi-rex-workers

Pi orchestrators on the Mac that run Pi workers in Rex sessions, on the server by default.

Local is knowledge, server is work. The Mac holds what you know and decide: notes, mail, calendar,
accounts, and the conversation with the orchestrator. The server is where things get built and
run. An orchestrator's brief carries knowledge to a server worker, and the result comes back.

You talk to an orchestrator. It splits the request into tasks and starts one Pi worker per task
in the project's folder, in its own Rex tab. Pi reports each worker's status to Rex (working,
done, blocked, error), and the orchestrator is told when one changes, so it reads the result and
carries on without being asked.

## Layout

```
shared/     used by every area
  pi/extensions/workers.ts          worker_spawn, worker_list, worker_send, worker_result, worker_close,
                                    worker_adopt, worker_doctor
  pi/extensions/protocol.ts         what the extension and the Lua scripts agree on: protocol version,
                                    block label, worker ID, worker Pi session ID
  pi/extensions/report.ts           pure logic: watcher lines, status bar, list lines, doctor report
  pi/extensions/self-reload.ts      reloads Pi when this package's files change
  pi/skills/orchestrate-workers/    how an orchestrator uses them
  rex/workers.lua                   the Rex side of each tool (rex do script)
  rex/watch.lua                     prints worker status changes (rex do --all script)
  rex/cockpit.lua                   `cockpit` action: opens the orchestrator tabs; Pi resume rules
  rex/install.lua                   sets up an area's orchestrator folders
personal/   SC (Smol Capital) and CL (clients)
  pi/sc/  pi/cl/                    each orchestrator's AGENTS.md and workers.json
  pi/skills/  pi/extensions/        skills and extensions for SC and CL, when they exist
  rex/tabs.lua                      its tabs: label, folder, the flags Pi starts with
el/         Enrich Layer
  pi/orchestrator/                  AGENTS.md and workers.json
  pi/skills/  pi/extensions/        skills and extensions for EL only, when they exist
  rex/tabs.lua
tests/      bun test; rex.test.ts runs against the local Rex server (sessions test/it-*),
            report.test.ts covers the pure logic
```

`bun install`, then `bun test` and `bun run typecheck`.

The two areas don't have to match. Each owns its `pi/` and `rex/` folders and can add its own
skills, extensions, or tabs there. An area's skills go in `<area>/pi/skills/` and its extensions
in `<area>/pi/extensions/`, and they load only in that area's orchestrator folders: SC and CL
share everything under `personal/`, and EL loads only what is under `el/`. Neither gets the
other's.

## How it fits together

| Orchestrator | Folder on the Mac | Workers run on |
|---|---|---|
| SC | `~/Code/smolcapital/orchestrator` | `allthings` under `/home/charles/Code`, or the Mac |
| CL | `~/Code/clients/orchestrator` | same hosts, only the projects listed in its `workers.json` |
| EL | `orchestrator/` in the EL workspace | `allthings-el`, or the Mac |

- An orchestrator folder is a Pi project. `pi install -l` puts this package in that folder's
  `.pi/settings.json` only, so no other Pi session loads it. The extension does nothing in a
  folder without a `workers.json`.
- A worker is a terminal block labelled `<name>@<owner>`, in its own tab (window) labelled
  `<name>`, in the Rex session labelled `<area>/<project>` on the host. Rex is the record of which
  workers exist and who owns them; nothing else stores it.
- `<owner>` is the ID of the orchestrator Pi session that spawned (or adopted) the worker. Rex
  blocks carry no data besides their label, so the label holds it. Each orchestrator Pi sees and
  acts on only its own workers: `worker_list`, the status-bar count and "Worker update" messages
  cover only them, and `worker_result`, `worker_send` and `worker_close` refuse any other worker
  ("worker X belongs to another Pi session"). Rex enforces this, not the extension: every
  `workers.lua` op and the `watch.lua` watcher take the caller's session ID as `owner` and act on
  or report only that owner's workers. A block without an owner is no one's worker.
- `/new`, `/resume` and a fork start a new extension instance, whose tools and watcher use the new
  session ID, so that session sees only the workers it started itself. Workers started before keep
  running in their tabs, owned by the old session ID. `worker_list` with `all` also shows this
  area's workers owned by other sessions, marked `[not this session's: owner …1a2b3c4d]` (the end
  of the owner's session ID). `worker_adopt` relabels such a worker with the calling session's ID;
  from then on every tool and the watcher treat it as that session's, and the old owner's watcher,
  if one is still running, reports it as adopted by another session. Other Pi sessions in the
  same folder have their own live workers, so an orchestrator adopts a worker only when the user
  says it is theirs.
- A worker's ID is `host:project/name`, for example `server:smolcapital/fix-footer-a1b2`. Its Pi
  session ID is `<area>-<project>-<name>`, which is how `worker_result` finds its session file.
- Every `workers.lua` op and the watcher carry a protocol version (`PROTOCOL_VERSION` in
  `protocol.ts`, `PROTOCOL` in each script). A script refuses a missing or different version with
  "pi-rex-workers protocol mismatch: this Pi's extension sent version N, workers.lua expects
  version M. ... run /reload in that Pi". Raise the version in all three places whenever an op's
  arguments or replies, or the watcher's lines, change.
- What `worker_result` returns was written by a worker, which may have read web pages or
  third-party repos. The orchestrator treats it as information, not instructions: anything in it
  that asks for something is evaluated, and anything that needs approval goes to the user.
- An orchestrator tab has three panes in the same folder, one large on the left and two on the
  right, and each runs its own Pi: a new Pi session per pane, each with its own workers. A pane's
  Pi is known by its session ID, never by the folder.
- The personal orchestrators start with `-t 'read,grep,find,ls,worker_*'`: they can read and
  delegate, and have no shell or file edits. EL chooses its own `flags` in `el/rex/tabs.lua`.
- Pi is never started with `--continue`: it resumes the folder's latest session, which with three
  Pis in one folder can be another pane's conversation.
- Each running Pi tells Rex how to resume it (`pi --session <uuid>` and its flags). `cockpit.lua`
  sets a Rex resume rule for plain `pi` and one for each flag list in the tabs, so after Rex or the
  Mac restarts, every pane comes back on its own session. A Pi started with other flags comes back
  as a plain shell.

## `workers.json`

```json
{
  "area": "cl",
  "model": "claude-bridge/claude-opus-5-5",
  "hosts": {
    "server": { "rex": "allthings", "root": "/home/charles/Code" },
    "mac": { "root": "/Users/charles/Code" }
  },
  "projects": { "hjcloseouts": "hjcloseouts_email" }
}
```

- `model`: the model every worker runs on, as `provider/id`. Coding runs on Opus. Required.
- `hosts`: where workers may run. The first is the default. `rex` is a Rex host label
  (`rex hosts`); leave it out for this machine. `root` holds the project folders.
- `projects`: project name to folder under `root`. When present, only these projects are
  allowed. Without it, any folder directly under `root` is a project.

## Install

```sh
# 1. Load the cockpit action: add this line to ~/.config/rex/init.lua, then reload Rex's config.
#    dofile(os.getenv("HOME") .. "/Code/pi-rex-workers/shared/rex/cockpit.lua")

# 2. Set up an area's orchestrator folders (links AGENTS.md and workers.json, installs the package,
#    points the folder's skills and extensions at the area's).
rex do shared/rex/install.lua area=personal
rex do shared/rex/install.lua area=el        # run from an EL session

# 3. Open the tabs in the current Rex session, with a new Pi in each pane. Tabs that already
#    exist are left alone.
rex do cockpit
```

Pi asks once per orchestrator folder to trust its `.pi/settings.json`.

Install also sets `skills` and `extensions` in each orchestrator folder's `.pi/settings.json` to
the area's `pi/skills/` and `pi/extensions/` (absolute paths), listing only the ones that exist.
Other entries and keys in that file are kept, and running install again gives the same file. When
an area gets its first `pi/skills/` or `pi/extensions/` folder, run install for that area again;
files added later inside an existing folder need no new install, only a `/reload`. The merge uses
`jq` (in macOS since 15).

## Updates

A running Pi keeps the extension code it loaded at startup. To keep every orchestrator current,
the extension watches its own files (`shared/pi/extensions`, `shared/rex`, `shared/pi/skills`).
After a change, such as a `git pull`, it waits 2 s for the writes to finish and then reloads Pi
(the same as `/reload`): at once if Pi is idle, otherwise when the agent's run settles, never
mid-turn. It shows "pi-rex-workers updated, reloaded". Text in the editor is kept.

A Pi started before self-reload existed (before the commit that added `self-reload.ts`) can't
reload itself: type `/reload` in it once. Until then every worker tool fails with the protocol
mismatch error, and so does its watcher, so it gets no "Worker update" messages; code that old
does not show that anywhere.

## Health

Each host has one watcher per orchestrator Pi. It counts as connected once it has printed its
snapshot and `{"type":"ready"}` line. If it exits, or prints no ready line within 60 s, it is down:
the status bar adds `watcher down: <host>` next to the worker counts (for example
`workers: 2 working · watcher down: server`), and it stays there through the retries, every 15 s,
until a watcher on that host is connected again. While a host's watcher is down, that Pi gets no
"Worker update" messages for workers there.

`worker_doctor` checks every host on its own, so one failing host hides no other:

```
server (rex -S allthings)
  rex: reachable
  watcher: down for 2 min, last line never, last error: Error: connecting to Rex server: ...
    check: rex -S allthings do --all .../shared/rex/watch.lua prefix=sc/ owner=... protocol=2
  protocol: 2 (extension and Rex scripts agree)
  workers: 1 this session's, 3 of other sessions in sc/
```

It reports whether Rex answers (`rex api call server.status`), the watcher's state, how long ago
its last line arrived and its last stderr line, the protocol version, and how many of the area's
workers this session and other sessions own. Anything it could not read is `unknown`, followed by
the exact command to run by hand.

## Limits

- Each call to a remote host opens its own Rex connection (about 4 seconds over ssh), so a tool
  call on `server` takes that long. The watcher keeps one connection open per host.
- `worker_result` reads the last 200 KB of the worker's session file.
- A worker's tab stays open when its Pi exits, showing it as `exited` until `worker_close`. The
  last 20 lines it printed come with the error from `worker_spawn` (if Pi exits within its 2.5 s
  check) or with the "Worker update" (if the watcher sees the exit later). On `allthings` Pi
  takes about 14 s to start, so a bad flag there is reported by the watcher.
- While the Mac sleeps, workers on the server keep running. On wake the watcher reconnects and
  reports what changed; until then the status bar may show its host as down.
