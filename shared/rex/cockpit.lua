-- Loaded from ~/.config/rex/init.lua. Defines the `cockpit` action, which opens one tab per
-- orchestrator in the current session: Pi in a large left pane, two half panes on the right.
-- Each area lists its own tabs in <area>/rex/tabs.lua.
local repo = os.getenv("HOME") .. "/Code/pi-rex-workers"
local SHELL = "com.superlogical.terminal.shell"

local tabs = {}
for _, area in ipairs({ "el", "personal" }) do
  for _, tab in ipairs(dofile(repo .. "/" .. area .. "/rex/tabs.lua")) do tabs[#tabs + 1] = tab end
end

local function pane(tab, input)
  return rex.layout.block{ flavor = SHELL, options = { cwd = tab.dir, initial_input = input } }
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
          layout = rex.layout.horizontal(0.6, pane(tab, tab.pi .. "\n"), rex.layout.vertical(0.5, pane(tab), pane(tab))),
        }
        if not r then error(tab.label .. ": " .. tostring(e), 0) end
        opened[#opened + 1] = tab.label
      end
    end
    return { opened = opened }
  end,
}
