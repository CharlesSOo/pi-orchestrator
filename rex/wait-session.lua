-- Wait until the Pi in a Rex session stops working, then say what state it is in.
--   rex [-S HOST] do -s SESSION wait-session.lua [tail=30]
-- Prints one JSON object and exits: { state, kind?, msg?, tail }.
--   state  done, blocked or error, as Pi reports it to Rex (Program Status), or exited when its
--          process ended.
--   tail   the last non-blank lines of its terminal.
-- A session that is destroyed while this waits ends the script with no output.
local TERM = "com.superlogical.terminal"
local FINAL = { done = true, blocked = true, error = true }
local tail_lines = tonumber(rex.args.tail) or 30
local sid = rex.session_id
local finished = false

local function tail(block_id)
  local r = rex.block.call(TERM, "format", { session_id = sid, block_id = block_id, format = "text", trim = true, unwrap = true })
  local lines = {}
  for line in ((r and r.content) or ""):gmatch("[^\n]+") do
    if line:find("%S") then lines[#lines + 1] = line end
  end
  return table.concat(lines, "\n", math.max(1, #lines - tail_lines + 1))
end

local function finish(block_id, state, kind, msg)
  if finished then return end
  finished = true
  print(rex.json.encode{ state = state, kind = kind, msg = msg, tail = tail(block_id) })
  io.stdout:flush()
  rex.stop(0)
end

-- Pi's own status record: the one from app "pi". Its children report as "pi-subagents".
local function pi_record(records)
  for _, rec in ipairs(records or {}) do
    if rec.app == "pi" then return rec end
  end
end

-- Handlers first, then the current state, so a finish in between is not missed.
rex.on("terminal.program_status_changed", function(ctx, ev)
  local rec = ev.record or {}
  if rec.app == "pi" and FINAL[rec.state] then finish(ctx.block_id, rec.state, rec.kind, rec.msg) end
end)

local pi_blocks = {}
rex.on("terminal.child_exited", function(ctx, ev)
  if pi_blocks[ctx.block_id] then finish(ctx.block_id, "exited", nil, ev.error or ("exit " .. tostring(ev.exit_code))) end
end)

local l, err = rex.call("session.list_blocks", { session_id = sid })
if err ~= nil then error(err, 0) end
local terminals = 0
for _, b in ipairs(l.blocks or {}) do
  if b.creator_name == TERM then
    terminals = terminals + 1
    pi_blocks[b.block_id] = true
    local r = rex.block.call(TERM, "program_status", { session_id = sid, block_id = b.block_id })
    local rec = pi_record(r and r.records)
    if rec and FINAL[rec.state] then finish(b.block_id, rec.state, rec.kind, rec.msg) end
    local p = rex.block.call(TERM, "process", { session_id = sid, block_id = b.block_id })
    if p and p.last_exit then finish(b.block_id, "exited", nil, "its process had already ended") end
  end
end
if terminals == 0 then error("the session has no terminal", 0) end
