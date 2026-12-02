# pi-rex-workers

Orchestrators on the Mac dispatch Pi workers into Rex sessions, on the server by default.

## Layout

One Rex session, `Main`, with one tab per area. Each tab: orchestrator Pi in a large left pane,
two half panes on the right (worker mirrors, once the fleet tools exist).

| Tab | Area | Orchestrator folder | Workers on |
|---|---|---|---|
| SC - Orchestrator | Smol Capital (personal) | `~/Code/smolcapital/orchestrator` | `allthings`, Mac |
| CL - Orchestrator | Clients | `~/Code/clients/orchestrator` | `allthings` (`~/Code/clients/<client>`), Mac |

Each orchestrator folder is a Pi project: `AGENTS.md` for its role, and `.pi/` for its own
packages, extensions, skills and MCP servers, so nothing leaks into global Pi.

`orchestrators/<area>/AGENTS.md` holds the source copy of each folder's `AGENTS.md`.

Scope: personal only (SC and CL). Enrich Layer has its own code tree and decides its own tooling;
it may reuse this, fork it, or do something else. Nothing here assumes parity with EL.

## Open a tab

```sh
bin/rex-orchestrator-tab "SC - Orchestrator" ~/Code/smolcapital/orchestrator
```

## Planned

- Pi extension: `spawn`, `list`, `send`, `result` tools and a watcher that wakes the orchestrator
  on worker status changes (Rex `terminal.program_status_changed`, reported by Pi via OSC 7501).
- Worker mirrors in the right-hand panes.
