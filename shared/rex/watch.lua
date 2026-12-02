-- Print one JSON line whenever a worker's status changes, until stopped.
--   rex [-S HOST] do --all watch.lua prefix=sc/
-- Starts with a snapshot of every worker, so a reader can diff after reconnecting.
local TERM = "com.superlogical.terminal"
local prefix = rex.args.prefix or error("prefix is required", 0)

local labels = {} -- session_id -> label, for every session seen
local blocks = {} -- block_id -> { session, name }, workers only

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
        if b.creator_name == TERM and (b.label or ""):sub(1, 1) ~= "." then blocks[b.block_id] = { session = s.label, session_id = s.session_id, name = b.label } end
      end
    end
  end
end

local function worker(ctx)
  if blocks[ctx.block_id] then return blocks[ctx.block_id] end
  if labels[ctx.session_id] ~= nil and not ours(labels[ctx.session_id]) then return nil end
  refresh()
  return blocks[ctx.block_id]
end

rex.on("terminal.program_status_changed", function(ctx, ev)
  local w = worker(ctx)
  if not w then return end
  local rec = ev.record or {}
  emit{ type = "status", session = w.session, name = w.name, state = rec.state, kind = rec.kind, msg = rec.msg }
end)

-- Pi exited, or never started (bad folder, missing binary): the block stays open with no status.
rex.on("terminal.child_exited", function(ctx, ev)
  local w = worker(ctx)
  if not w then return end
  emit{ type = "status", session = w.session, name = w.name, state = "exited", msg = ev.error or ("exit " .. tostring(ev.exit_code)) }
end)

rex.on("block_closed", function(ctx, ev)
  local id = ev.block_id or ctx.block_id
  local w = blocks[id]
  if not w then return end
  blocks[id] = nil
  emit{ type = "closed", session = w.session, name = w.name }
end)

refresh()
for id, w in pairs(blocks) do
  local r = rex.block.call(TERM, "program_status", { session_id = w.session_id, block_id = id })
  local rec = r and r.records and r.records[1] or {}
  local p = rex.block.call(TERM, "process", { session_id = w.session_id, block_id = id })
  local state = (p and p.last_exit) and "exited" or rec.state or "none"
  emit{ type = "status", snapshot = true, session = w.session, name = w.name, state = state, kind = rec.kind, msg = rec.msg }
end
emit{ type = "ready" }
