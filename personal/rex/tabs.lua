-- Orchestrator tabs for the personal area. `config` names the folder under personal/pi/ with the
-- tab's AGENTS.md and workers.json; `flags` are the arguments after `pi` in each of the tab's panes.
-- The tool list keeps an orchestrator to reading and delegating: no shell, no file edits.
local code = os.getenv("HOME") .. "/Code"
local flags = { "-t", "read,grep,find,ls,worker_*" }
return {
  { label = "SC - Orchestrator", config = "sc", dir = code .. "/smolcapital/orchestrator", flags = flags },
  { label = "CL - Orchestrator", config = "cl", dir = code .. "/clients/orchestrator", flags = flags },
}
