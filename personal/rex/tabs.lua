-- Orchestrator tabs for the personal area. `config` names the folder under personal/pi/ with the
-- tab's AGENTS.md and workers.json; `pi` is typed into the left pane.
-- The tool list keeps an orchestrator to reading and delegating: no shell, no file edits.
local code = os.getenv("HOME") .. "/Code"
local pi = "pi --continue -t 'read,grep,find,ls,worker_*'"
return {
  { label = "SC - Orchestrator", config = "sc", dir = code .. "/smolcapital/orchestrator", pi = pi },
  { label = "CL - Orchestrator", config = "cl", dir = code .. "/clients/orchestrator", pi = pi },
}
