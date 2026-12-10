# TODO

Background for these is in `docs/notes-2026-12.md`.

- [ ] Decide: which Claude account stays on this Mac, gmail or `m@charles.so`. A fish hook switches
      by folder today.
- [ ] `agents/shell.md`: runs a command in the background and wakes the orchestrator with the result,
      so it never waits inside a turn.
- [ ] `bin/wait-session LABEL [-S HOST]`: exits when that Rex session's Pi reports done, blocked or
      error. Run through `shell`, a finished Rex session becomes a wake.
- [ ] `spawn-session`: say how to be told when the session finishes (`wait-session` through `shell`).
- [ ] Rules: add "stay answerable" (no sleep or poll loops, no `async: false`, no `bg_wait`; anything
      over about a minute goes to a child or `shell`). A slow check runs through `shell`.
- [ ] Local mode: an `orchestrator.json` with no `ssh` means the projects are on this machine.
- [ ] Try it on a real run: a slow command and a Rex session running, a question asked meanwhile,
      both wakes arriving. Also watch the orchestrator keep its steps on the todo list.
- [ ] Read `/tmp/enrich-setup-report-3.md` when the Rex session `enrich-own-pi-setup` finishes, then
      move the personal-side copies of that area's session logs to the Trash.
- [ ] After 08:00 UTC (server Claude limit resets): run one worker and one reviewer on `allthings`,
      and one scout from the Enrich Layer orchestrator.
- [ ] When that passes: delete `~/Code/pi-rex-workers` on the Mac and close the two Rex sessions
      `orchestra-harness-audit` and `enrich-own-pi-setup`.
- [ ] Decide: client send credentials. `hjcloseouts_email/.env` on the server holds the Klaviyo key,
      so any agent with a shell there can send to customers.
- [ ] Delete the `enterworld.smol.capital` hostname and its Access app in Cloudflare (the Herdr tunnel
      behind it is stopped).
- [ ] `~/.agents/install.sh` would bring back three packages the live settings dropped (`ponytail`,
      `pi-plan-mode`, `rpiv-todo`). Fix the source list before running it.
- [ ] 2026-12-16: `bin/usage-report 7` here and with `allthings-dev`, against
      `docs/baseline-2026-12-09.md`.
- [ ] Retest the fan-out limit of 3 when the server is idle.
