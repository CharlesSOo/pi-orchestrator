-- Orchestrator tab for Enrich Layer. `config` names the folder under el/pi/ with the tab's
-- AGENTS.md and workers.json; `pi` is typed into the left pane.
return {
  { label = "EL - Orchestrator", config = "orchestrator", dir = os.getenv("HOME") .. "/el/orchestrator", pi = "pi --continue" },
}
