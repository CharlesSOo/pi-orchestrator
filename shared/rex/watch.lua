-- Print one JSON line whenever one of OWNER's workers changes status, until stopped.
--   rex [-S HOST] do --all watch.lua prefix=sc/ owner=<pi-session-id>
-- Starts with a snapshot of OWNER's workers, so a reader can diff after reconnecting.
-- Only OWNER's workers (blocks labelled NAME@OWNER) are ever reported; without an owner the
-- script fails instead of reporting anyone's. Blocks without an owner are not workers.
local TERM = "com.superlogical.terminal"
local TAIL_LINES = 20
local prefix = rex.args.prefix or error("prefix is required", 0)
-- A caller without an owner predates per-session workers. Keep in sync with workers.lua.
local me = rex.args.owner
if not me or me == "" then
  error("no owner given: this Pi's pi-rex-workers extension is outdated, run /reload in it", 0)
end

local labels = {} -- session_id -> label, for every session seen
local blocks = {} -- block_id -> { session, session_id, name, owner }, every owner's workers

-- A worker block's name and owner, from its label NAME@OWNER. Keep in sync with workers.lua.
local function parse(b)
  if b.creator_name ~= TERM then return nil end
  return (b.label or ""):match("^([^@]+)@(.+)$")
end

-- The last non-blank lines of a block's screen and scrollback. Keep in sync with workers.lua.
local function tail(sid, block_id)
  local r = rex.block.call(TERM, "format", { session_id = sid, block_id = block_id, format = "text", trim = true, unwrap = true })
  local lines = {}
  for line in ((r and r.content) or ""):gmatch("[^\n]+") do
    if line:find("%S") then lines[#lines + 1] = line end
  end
  return table.concat(lines, "\n", math.max(1, #lines - TAIL_LINES + 1))
end

local function emit(t)
  print(rex.json.encode(t))
  io.stdout:flush()
end

local function ours(label)
  return label ~= nil and label:sub(1, #prefix) == prefix
end

local function refresh()
  local r = rex.call("session.list")
  for _, s in ipairs(r and r.sessions or {}) do
    labels[s.session_id] = s.label or ""
    if ours(s.label) then
      rex.call("session.attach", { session_id = s.session_id })
      local l = rex.call("session.list_blocks", { session_id = s.session_id })
      for _, b in ipairs(l and l.blocks or {}) do
        local name, owner = parse(b)
        if owner then blocks[b.block_id] = { session = s.label, session_id = s.session_id, name = name, owner = owner } end
      end
    end
  end
end

-- The worker behind an event, if it is one of OWNER's.
local function worker(ctx)
  local w = blocks[ctx.block_id]
  if not w then
    if labels[ctx.session_id] ~= nil and not ours(labels[ctx.session_id]) then return nil end
    refresh()
    w = blocks[ctx.block_id]
  end
  if w and w.owner == me then return w end
end

rex.on("terminal.program_status_changed", function(ctx, ev)
  local w = worker(ctx)
  if not w then return end
  local rec = ev.record or {}
  emit{ type = "status", session = w.session, name = w.name, state = rec.state, kind = rec.kind, msg = rec.msg }
end)

-- Pi exited, or never started (bad folder, missing binary, bad flag): the block stays open with
-- no status. Its last lines say why.
rex.on("terminal.child_exited", function(ctx, ev)
  local w = worker(ctx)
  if not w then return end
  emit{
    type = "status", session = w.session, name = w.name, state = "exited",
    msg = ev.error or ("exit " .. tostring(ev.exit_code)), output = tail(w.session_id, ctx.block_id),
  }
end)

rex.on("block_closed", function(ctx, ev)
  local id = ev.block_id or ctx.block_id
  local w = blocks[id]
  blocks[id] = nil
  if not w or w.owner ~= me then return end
  emit{ type = "closed", session = w.session, name = w.name }
end)

refresh()
for id, w in pairs(blocks) do
  if w.owner == me then
    local r = rex.block.call(TERM, "program_status", { session_id = w.session_id, block_id = id })
    local rec = r and r.records and r.records[1] or {}
    local p = rex.block.call(TERM, "process", { session_id = w.session_id, block_id = id })
    local state = (p and p.last_exit) and "exited" or rec.state or "none"
    emit{ type = "status", snapshot = true, session = w.session, name = w.name, state = state, kind = rec.kind, msg = rec.msg }
  end
end
emit{ type = "ready" }
