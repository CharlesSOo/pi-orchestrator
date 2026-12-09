# pi-rex-workers

Files for the personal Pi sessions that hand project work to the server: the SC (personal) and CL
(client) area prompts, the fan-out workflow, and two small scripts. Enrich Layer has its own setup
in its own workspace and shares nothing with this repo; see "Being removed" below.

What was changed on 2026-12-09, and why, is in `TODO.md`. `PLAN.md` is the earlier design this grew
from.

## How it works

You talk to a Pi in an area folder on the Mac (Fable 5.2). Projects live on the server, so that
session answers questions itself and picks the lightest route for project work:

| Route | When |
|---|---|
| Here, over `ssh allthings-dev` | questions, and anything a few commands settle |
| One `worker` child on the server | a change whose result the conversation needs |
| The fan-out workflow | parts that do not wait on each other |
| A Rex session on the server (`spawn-session -S allthings`) | long or independent work you want to watch or steer |

A worker owns a change from reading the code to passing tests. The session then runs the project's
own test or build command itself; a separate `reviewer` is for projects with nothing to run and for
changes that are expensive to undo. The rules are in each area's `AGENTS.md`; they are short on
purpose, and the two files differ only in identity, boundaries and the project list.

Children are pi-subagents agents (`scout`, `worker`, `reviewer`). Their models and thinking levels
are in `subagents.agentOverrides`, in `~/.agents/pi/settings.json` (the source `install.sh`
generates `~/.pi/agent/settings.json` from). The reviewer is a user-level copy,
`~/.agents/pi/agents/reviewer.md`.

## Layout

```
personal/pi/sc/AGENTS.md        SC area prompt; ~/Code/smolcapital/orchestrator/AGENTS.md links here
personal/pi/cl/AGENTS.md        CL area prompt; ~/Code/clients/orchestrator/AGENTS.md links here
shared/workflows/fan-out.js     several children at once: 3 at a time, one retry on a transient launch
                                failure, a row per task, long replies cut short
shared/bin/close-child-tabs     closes the idle tabs finished children leave open
shared/bin/usage-report         token use per session folder, here or on another machine
docs/baseline-2026-12-09.md     usage before the changes
docs/audits/                    the prompt and harness audits the changes came from
```

## Measuring

```sh
shared/bin/usage-report 7                  # this Mac, last 7 days
shared/bin/usage-report 7 allthings-dev    # the server
```

`ctx/turn` times `turns` is what uses up the weekly window. Compare with
`docs/baseline-2026-12-09.md`.

## Being removed

The Rex worker tools (`shared/pi/extensions/`, `shared/rex/`, `tests/`, `package.json`) and the `el/`
folder are used only by the Enrich Layer orchestrator. They go once that area runs from its own
workspace.
