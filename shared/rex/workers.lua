-- Worker operations against one Rex server, each in a single connection.
--   rex [-S HOST] do workers.lua --args '{"op":"list","prefix":"sc/"}'
-- A worker is a terminal block labelled NAME in the session labelled AREA/PROJECT, running Pi.
--
-- ops: list   { prefix }
--      spawn  { session, name, command }
--      send   { session, name, text }
--      result { session, name, pi_session, bytes? }
--      close  { session, name }
local TERM = "com.superlogical.terminal"
local a = rex.args

local function call(method, args)
  local r, err = rex.call(method, args)
  if not r then error(method .. ": " .. tostring(err), 0) end
  return r
end

local function sessions(prefix)
  local out = {}
  for _, s in ipairs(call("session.list").sessions or {}) do
    if s.label and s.label:sub(1, #prefix) == prefix then out[#out + 1] = s end
  end
  return out
end

local function session_id(label)
  for _, s in ipairs(sessions(label)) do
    if s.label == label then return s.session_id end
  end
end

-- Session methods only answer on a connection attached to that session.
local function blocks_of(sid)
  rex.call("session.attach", { session_id = sid })
  return call("session.list_blocks", { session_id = sid }).blocks or {}
end

local function find(label, name)
  local sid = session_id(label)
  if not sid then error("no session " .. label, 0) end
  for _, b in ipairs(blocks_of(sid)) do
    if b.label == name then return sid, b.block_id end
  end
  error("no worker " .. name .. " in " .. label, 0)
end

-- The status the program in a block last reported (OSC 7501), or an empty table.
local function status(sid, block_id)
  local r = rex.block.call(TERM, "program_status", { session_id = sid, block_id = block_id })
  local best
  for _, rec in ipairs(r and r.records or {}) do
    if not best or (rec.updated_at or "") > (best.updated_at or "") then best = rec end
  end
  return best or {}
end

if a.op == "list" then
  local out = {}
  for _, s in ipairs(sessions(a.prefix)) do
    for _, b in ipairs(blocks_of(s.session_id)) do
      if b.creator_name == TERM then
        local rec = status(s.session_id, b.block_id)
        out[#out + 1] = {
          session = s.label, name = b.label,
          state = rec.state or "none", kind = rec.kind, msg = rec.msg, updated_at = rec.updated_at,
        }
      end
    end
  end
  return { workers = out }
end

if a.op == "spawn" then
  local sid = session_id(a.session)
  if sid then
    for _, b in ipairs(blocks_of(sid)) do
      if b.label == a.name then error("worker " .. a.name .. " already exists in " .. a.session, 0) end
    end
  end
  local layout = { block = { flavor = TERM .. ".shell", label = a.name, options = { command = a.command } } }
  local block_id
  if sid then
    local r = call("session.new_window", { session_id = sid, window_label = a.name, layout = layout, focus = false })
    block_id = r.block_ids[1]
  else
    local r = call("session.create", { label = a.session, initial_windows = { { window_label = a.name, layout = layout } } })
    sid, block_id = r.session_id, r.initial_windows[1].block_ids[1]
  end
  -- A missing project folder makes the command fail at once. Rex keeps a failed terminal open,
  -- so report the failure and close it.
  rex.sleep(2.5)
  local p = rex.block.call(TERM, "process", { session_id = sid, block_id = block_id })
  if p and p.last_exit then
    rex.call("block.close", { session_id = sid, block_id = block_id })
    error("worker exited at once (" .. tostring(p.last_exit.error or p.last_exit.exit_code) .. "); does the project folder exist on this host?", 0)
  end
  return { session_id = sid, block_id = block_id }
end

if a.op == "send" then
  local sid, block_id = find(a.session, a.name)
  -- Bracketed paste keeps a multi-line message as one message; Enter then submits it.
  local function write(data)
    local r, err = rex.block.call(TERM, "write", { session_id = sid, block_id = block_id, data = data })
    if not r then error("write: " .. tostring(err), 0) end
  end
  write("\27[200~" .. a.text .. "\27[201~")
  rex.sleep(0.3)
  write("\r")
  return { sent = true }
end

-- The end of the worker's Pi session file, as base64, with its current status. Rex's own file
-- copy (rex cp) needs a newer server than some hosts run, so a detached terminal prints the
-- bytes between two markers (macOS prints a login banner first) and we read its screen.
if a.op == "result" then
  local sid, worker_block = find(a.session, a.name)
  local script = 'f=$(ls -t -- "$HOME"/.pi/agent/sessions/*/*_"$1".jsonl 2>/dev/null | head -1); '
    .. '[ -n "$f" ] || exit 3; echo @@BEGIN; tail -c "$2" -- "$f" | base64; echo @@END'
  local b = call("session.new_block", {
    session_id = sid, flavor = TERM .. ".shell", label = "read",
    options = {
      command = { "sh", "-c", script, "sh", a.pi_session, tostring(a.bytes or 200000) },
      shell = "none", exit = { on_completion = false },
    },
  })
  local exit
  for _ = 1, 100 do
    local p = rex.block.call(TERM, "process", { session_id = sid, block_id = b.block_id })
    exit = p and p.last_exit
    if exit then break end
    rex.sleep(0.1)
  end
  local out = rex.block.call(TERM, "format", { session_id = sid, block_id = b.block_id, format = "text", trim = true })
  rex.call("block.close", { session_id = sid, block_id = b.block_id })
  if not exit then error("reading the session file timed out", 0) end
  if exit.exit_code ~= 0 then error("no Pi session file for " .. a.pi_session, 0) end
  local rec = status(sid, worker_block)
  local base64 = (out and out.content or ""):match("@@BEGIN%s(.-)@@END") or ""
  return { base64 = base64, state = rec.state or "none", kind = rec.kind, msg = rec.msg }
end

if a.op == "close" then
  local sid, block_id = find(a.session, a.name)
  call("block.close", { session_id = sid, block_id = block_id })
  -- Closing a session's last worker leaves an empty session behind; remove it.
  if #blocks_of(sid) == 0 then rex.call("session.destroy", { session_id = sid }) end
  return { closed = true }
end

error("unknown op: " .. tostring(a.op), 0)
