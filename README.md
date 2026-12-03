# pi-rex-workers

You talk to an orchestrator: a Pi in an orchestrator folder (SC, CL or EL), three panes per Rex
tab, a separate Pi in each pane. It answers knowledge questions itself. Real work (code, builds,
deploys, long jobs) it hands to a worker: an interactive Pi in its own Rex tab on the server, in
the project's folder. The orchestrator that started a worker, and only that one, is told when it
finishes, fails or needs input, reads its reply and can message it.

## Layout

```
package.json                    Pi package: the worker tools
shared/pi/extensions/workers.ts worker_spawn, worker_list, worker_send, worker_result, worker_close;
                                the watcher, the status bar and the tools' rules (promptGuidelines)
shared/pi/extensions/report.ts  pure logic: worker IDs, watcher lines, status bar
shared/pi/extensions/self-reload.ts  reloads Pi when this package's files change
shared/rex/workers.lua          the Rex side of each tool (rex do script)
shared/rex/watch.lua            prints status changes of one owner's workers (rex do --all script)
personal/                       Pi package for SC and CL: pi/skills, pi/extensions
  pi/sc/  pi/cl/                each orchestrator's AGENTS.md and workers.json
el/                             Pi package for EL: pi/skills, pi/extensions
  pi/orchestrator/              AGENTS.md and workers.json
tests/                          bun test; rex.test.ts runs against the local Rex (sessions test/it-*)
```

`bun install`, then `bun test` and `bun run typecheck`.

## Model

- A worker is a terminal block labelled `<name>@<owner>` in its own tab, in the Rex session
  `<area>/<project>` on the server. `<owner>` is the Pi session ID of the orchestrator that spawned
  it. Rex is the only record; every `workers.lua` op and the watcher act on the caller's workers
  only, and refuse others ("worker X belongs to another Pi session").
- `/new`, `/resume` and a fork start a new Pi session; workers started before are no longer its
  workers. They keep running in their tabs until closed there.
- Workers run on one host: the server named in `workers.json`.
- A worker's ID is `project/name`, such as `smolcapital/fix-footer-a1b2`. Its Pi session ID is
  `<area>-<project>-<name>`, which is how `worker_result` finds its session file.
- One watcher per orchestrator Pi reports its workers' status changes as "Worker update"
  messages. The status bar shows the counts, and `watcher down` while it reconnects (every 15 s).
- The rules an orchestrator follows live in the tools' `promptGuidelines` in `workers.ts`. Each
  `AGENTS.md` says only who the orchestrator is and its boundaries.

## `workers.json`

```json
{ "area": "cl", "model": "claude-bridge/claude-opus-5-5", "rex": "allthings", "root": "/home/charles/Code",
  "projects": { "hjcloseouts": "hjcloseouts_email" } }
```

- `area`: names the Rex sessions (`<area>/<project>`). `model`: every worker's model. Required.
- `rex`: the server's Rex host label (`rex hosts`); leave it out for this machine.
- `root`: the folder that holds the projects on that host.
- `projects`: project name to folder under `root`. When present, only these projects are allowed.
  Without it, any folder directly under `root` is a project.

## Setup

For one orchestrator folder, here SC (CL uses `personal/pi/cl`; EL uses `el/pi/orchestrator` and
`el` as the area package):

```sh
cd ~/Code/smolcapital/orchestrator
ln -s ~/Code/pi-rex-workers/personal/pi/sc/AGENTS.md AGENTS.md
ln -s ~/Code/pi-rex-workers/personal/pi/sc/workers.json workers.json
pi install -l -a ~/Code/pi-rex-workers
pi install -l -a ~/Code/pi-rex-workers/personal
```

`-a` trusts the folder for that command; the second install needs it. An area's `pi/skills` and
`pi/extensions` may be missing; Pi skips them silently and loads them once they exist (`/reload`).

So Rex brings each pane back on its own Pi session after a restart, add to `~/.config/rex/init.lua`:

```lua
rex.set("resume.trust.pi", { command = { "pi", "--session", rex.match.uuid } })
```

Never start an orchestrator with `--continue`: with three Pis in one folder it can resume another
pane's conversation.

## Limits

- Each tool call opens its own ssh tunnel to the server's Rex, about 4 s per call. The watcher
  keeps one connection open.
- `worker_result` reads the last 200 KB of the worker's session file, printed by a helper block,
  because the server's Rex has no `rex cp`. Once the server's Rex is upgraded, `rex cp` replaces this.
- A worker whose Pi exits stays open as `exited` until `worker_close`; the last 20 lines it printed
  come with the `worker_spawn` error (exit within 2.5 s) or the "Worker update".
