-- Set up an area's orchestrator folders on this machine.
--   rex do shared/rex/install.lua area=personal
-- For each tab in <area>/rex/tabs.lua: create its folder, link AGENTS.md and workers.json from
-- <area>/pi/<config>/, install this package into that folder only (.pi/settings.json), and point
-- that file's `skills` and `extensions` at <area>/pi/skills and <area>/pi/extensions, each only
-- if it exists. Re-run it after an area gets its first skills or extensions folder.
local repo = os.getenv("HOME") .. "/Code/pi-rex-workers"
local area = rex.args.area or error("area is required (personal or el)", 0)

local function run(argv, opts)
  local r, err = rex.exec(argv, opts)
  if not r then error(table.concat(argv, " ") .. ": " .. tostring(err), 0) end
  if not r.ok then error(table.concat(argv, " ") .. ": " .. r.stderr .. r.stdout, 0) end
  return r
end

local function is_dir(path)
  local r = rex.exec({ "test", "-d", path })
  return r ~= nil and r.ok
end

-- In settings.json, set `skills` and `extensions` to the other entries they hold plus `skills`
-- and `extensions` (absolute paths, "" for none). Entries under `repo` are dropped first, so a
-- second run gives the same file and a removed area folder is no longer listed; a key left empty
-- is removed. jq keeps every other key as it is, including empty arrays and nulls, which a
-- rex.json round trip would turn into {} or drop.
local function set_resources(settings, repo, skills, extensions)
  local program = [[
    def set(k; p):
      ([(.[k] // [])[] | select(type != "string" or (startswith($repo + "/") | not))]
        + (if p == "" then [] else [p] end)) as $v
      | if $v == [] then del(.[k]) else .[k] = $v end;
    set("skills"; $skills) | set("extensions"; $extensions)
  ]]
  local r = run{ "jq", "--arg", "repo", repo, "--arg", "skills", skills, "--arg", "extensions", extensions,
    program, settings }
  local f = assert(io.open(settings, "w"))
  f:write(r.stdout)
  f:close()
end

local skills = repo .. "/" .. area .. "/pi/skills"
local extensions = repo .. "/" .. area .. "/pi/extensions"
if not is_dir(skills) then skills = "" end
if not is_dir(extensions) then extensions = "" end

local done = {}
for _, tab in ipairs(dofile(repo .. "/" .. area .. "/rex/tabs.lua")) do
  local source = repo .. "/" .. area .. "/pi/" .. tab.config
  run{ "mkdir", "-p", tab.dir }
  for _, file in ipairs({ "AGENTS.md", "workers.json" }) do
    run{ "ln", "-sf", source .. "/" .. file, tab.dir .. "/" .. file }
  end
  run({ "pi", "install", "-l", repo }, { cwd = tab.dir })
  set_resources(tab.dir .. "/.pi/settings.json", repo, skills, extensions)
  done[#done + 1] = tab.dir
end
return { installed = done }
