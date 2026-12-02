-- Loaded from ~/.config/rex/init.lua. Each area lists its own tabs in <area>/rex/tabs.lua.
-- Defines the `cockpit` action, which opens one tab per orchestrator in the current session: a
-- large left pane and two half panes on the right, each starting its own new Pi session with the
-- tab's flags. Also sets the resume rules that let Rex bring each pane back on its own Pi session
-- after a restart: one for plain `pi`, and one per flag list the tabs use, since Rex can't yet
-- match Pi's flags with a `flags` table.
local repo = os.getenv("HOME") .. "/Code/pi-rex-workers"
local SHELL = "com.superlogical.terminal.shell"

local tabs = {}
for _, area in ipairs({ "el", "personal" }) do
  for _, tab in ipairs(dofile(repo .. "/" .. area .. "/rex/tabs.lua")) do tabs[#tabs + 1] = tab end
end

-- Resume rules: `pi --session <uuid>` followed by exactly the flags, in the order Pi reports them.
local function trust_pi(name, flags)
  local command = { "pi", "--session", rex.match.uuid }
  for _, flag in ipairs(flags) do command[#command + 1] = flag end
  rex.set("resume.trust." .. name, { command = command })
end

trust_pi("pi_plain", {})
local trusted, names = {}, { pi_plain = true }
for _, tab in ipairs(tabs) do
  local key = table.concat(tab.flags, "\0")
  if #tab.flags > 0 and not trusted[key] then
    trusted[key] = true
    -- A rule's name can't hold a dot: keep letters and digits, e.g. pi_t_read_grep_find_ls_worker.
    local base = ("pi_" .. table.concat(tab.flags, " ")):gsub("[^%w]+", "_"):gsub("_+$", "")
    local name, n = base, 1
    while names[name] do n = n + 1; name = base .. "_" .. n end
    names[name] = true
    trust_pi(name, tab.flags)
  end
end

-- The line typed into each pane's shell: `pi` and the tab's flags, quoted where needed.
local function pi_command(flags)
  local words = { "pi" }
  for _, flag in ipairs(flags) do
    words[#words + 1] = flag:match("^[%w%-_.,/=:@]+$") and flag or "'" .. flag:gsub("'", "'\\''") .. "'"
  end
  return table.concat(words, " ") .. "\n"
end

local function pane(tab)
  return rex.layout.block{ flavor = SHELL, options = { cwd = tab.dir, initial_input = pi_command(tab.flags) } }
end

rex.action{
  name  = "cockpit",
  title = "Cockpit: Open Orchestrator Tabs",
  description = "Open a tab for each orchestrator that doesn't have one in this session.",
  run   = function(ctx)
    local view, err = rex.session.view{ session_id = ctx.session_id }
    if not view then error(err, 0) end
    local open = {}
    for _, w in ipairs(view.windows or {}) do open[w.label] = true end
    local opened = {}
    for _, tab in ipairs(tabs) do
      if not open[tab.label] then
        rex.exec({ "mkdir", "-p", tab.dir })
        local r, e = rex.session.new_window{
          session_id = ctx.session_id, window_label = tab.label, focus = false,
          layout = rex.layout.horizontal(0.6, pane(tab), rex.layout.vertical(0.5, pane(tab), pane(tab))),
        }
        if not r then error(tab.label .. ": " .. tostring(e), 0) end
        opened[#opened + 1] = tab.label
      end
    end
    return { opened = opened }
  end,
}
