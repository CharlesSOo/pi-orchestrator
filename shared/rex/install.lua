-- Set up an area's orchestrator folders on this machine.
--   rex do shared/rex/install.lua area=personal
-- For each tab in <area>/rex/tabs.lua: create its folder, link AGENTS.md and workers.json from
-- <area>/pi/<config>/, and install this package into that folder only (.pi/settings.json).
local repo = os.getenv("HOME") .. "/Code/pi-rex-workers"
local area = rex.args.area or error("area is required (personal or el)", 0)

local function run(argv, opts)
  local r, err = rex.exec(argv, opts)
  if not r then error(table.concat(argv, " ") .. ": " .. tostring(err), 0) end
  if not r.ok then error(table.concat(argv, " ") .. ": " .. r.stderr .. r.stdout, 0) end
end

local done = {}
for _, tab in ipairs(dofile(repo .. "/" .. area .. "/rex/tabs.lua")) do
  local source = repo .. "/" .. area .. "/pi/" .. tab.config
  run{ "mkdir", "-p", tab.dir }
  for _, file in ipairs({ "AGENTS.md", "workers.json" }) do
    run{ "ln", "-sf", source .. "/" .. file, tab.dir .. "/" .. file }
  end
  run({ "pi", "install", "-l", repo }, { cwd = tab.dir })
  done[#done + 1] = tab.dir
end
return { installed = done }
