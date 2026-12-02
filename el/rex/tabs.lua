-- Orchestrator tab for Enrich Layer. `config` names the folder under el/pi/ with the tab's
-- AGENTS.md and workers.json; `flags` are the arguments after `pi` in each of the tab's panes.
return {
  { label = "EL - Orchestrator", config = "orchestrator", dir = os.getenv("HOME") .. "/el/orchestrator", flags = {} },
}
