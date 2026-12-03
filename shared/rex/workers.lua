-- Worker operations against one Rex server, each in a single connection.
--   rex [-S HOST] do workers.lua --args '{"protocol":2,"op":"list","prefix":"sc/","owner":"<pi-session-id>"}'
-- A worker is a terminal block labelled NAME@OWNER in the session labelled AREA/PROJECT, running
-- Pi. OWNER is the ID of the Pi session that owns it (spawned or adopted it): Rex blocks carry no
-- other data, so the label is where ownership is recorded. Every op acts only on the caller's
-- (OWNER's) workers, except list with all, which also reports other owners' workers, and adopt.
--
-- ops: list   { prefix, owner, all? }
--      spawn  { session, name, owner, dir, command }
--      send   { session, name, owner, text }
--      result { session, name, owner, pi_session, bytes? }
--      close  { session, name, owner }
--      adopt  { session, name, owner }  relabel another owner's worker as OWNER's
-- Every op also carries protocol, which must equal PROTOCOL.
local TERM = "com.superlogical.terminal"
local TAIL_LINES = 20
-- Keep in sync with PROTOCOL_VERSION in shared/pi/extensions/protocol.ts, and with watch.lua.
local PROTOCOL = 2
local a = rex.args
-- A Pi running older extension code than this script on disk. Keep in sync with watch.lua.
if a.protocol ~= PROTOCOL then
  error(("pi-rex-workers protocol mismatch: this Pi's extension sent version %s, workers.lua expects version %d. "
    .. "The Pi is running outdated extension code: run /reload in that Pi."):format(tostring(a.protocol or "none"), PROTOCOL), 0)
end
if type(a.owner) ~= "string" or a.owner == "" then error("owner is required", 0) end

-- A worker block's label. Keep in sync with workerLabel in protocol.ts.
local function label(name, owner) return name .. "@" .. owner end

-- A worker block's name and owner, from its label. Other blocks (probes, plain shells) give nil.
-- Keep in sync with watch.lua.
local function parse(b)
  if b.creator_name ~= TERM then return nil end
  return (b.label or ""):match("^([^@]+)@(.+)$")
end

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

-- The caller's worker NAME in session SESSION, and its owner. A worker of another Pi session is
-- refused here, where its owner is read, so a worker ID alone never grants access; adopt passes
-- any_owner to reach it.
local function find(session, name, any_owner)
  local sid = session_id(session)
  if not sid then error("no session " .. session, 0) end
  for _, b in ipairs(blocks_of(sid)) do
    local n, owner = parse(b)
    if n == name then
      if owner ~= a.owner and not any_owner then error("worker " .. name .. " belongs to another Pi session", 0) end
      return sid, b.block_id, owner
    end
    if b.label == name then error("worker " .. name .. " has no owning Pi session", 0) end
  end
  error("no worker " .. name .. " in " .. session, 0)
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

-- Run argv in a detached, unshelled block of session sid and wait for it to exit.
-- Returns the exit record (nil on timeout) and the block's screen text.
-- Its label starts with "." so the watcher ignores it.
local function probe(sid, argv, label)
  rex.call("session.attach", { session_id = sid })
  local b = call("session.new_block", {
    session_id = sid, flavor = TERM .. ".shell", label = label,
    options = { command = argv, shell = "none", exit = { on_completion = false } },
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
  return exit, out and out.content or ""
end

-- The block's process has ended (Pi exited or never started).
local function exited(sid, block_id)
  local p = rex.block.call(TERM, "process", { session_id = sid, block_id = block_id })
  return p and p.last_exit
end

-- The last non-blank lines of a block's screen and scrollback: what a program printed before it
-- ended (its stderr goes to the terminal too). Keep in sync with watch.lua.
local function tail(sid, block_id)
  local r = rex.block.call(TERM, "format", { session_id = sid, block_id = block_id, format = "text", trim = true, unwrap = true })
  local lines = {}
  for line in ((r and r.content) or ""):gmatch("[^\n]+") do
    if line:find("%S") then lines[#lines + 1] = line end
  end
  return table.concat(lines, "\n", math.max(1, #lines - TAIL_LINES + 1))
end

if a.op == "list" then
  local out = {}
  for _, s in ipairs(sessions(a.prefix)) do
    for _, b in ipairs(blocks_of(s.session_id)) do
      local name, owner = parse(b)
      if owner and (owner == a.owner or a.all) then
        local rec = status(s.session_id, b.block_id)
        local state = rec.state or "none"
        if exited(s.session_id, b.block_id) then state = "exited" end
        out[#out + 1] = {
          session = s.label, name = name, owner = owner,
          state = state, kind = rec.kind, msg = rec.msg, updated_at = rec.updated_at,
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
      if parse(b) == a.name then error("worker " .. a.name .. " already exists in " .. a.session, 0) end
    end
  end
  -- Check the project folder before starting anything: a worker whose `cd` fails sits in a dead
  -- shell that never reports a status. The check needs a session to run in.
  local created = false
  if not sid then
    sid = call("session.create", { label = a.session }).session_id
    created = true
  end
  -- Judge by output, not exit code: on macOS the block runs under login(1), which exits 0.
  local _, out = probe(sid, { "sh", "-c", '[ -d "$1" ] && echo @@DIR_OK', "sh", a.dir }, ".check")
  if not out:find("@@DIR_OK", 1, true) then
    if created then rex.call("session.destroy", { session_id = sid }) end
    error("project folder " .. a.dir .. " does not exist on this host", 0)
  end
  -- The block stays open when Pi exits (Rex would close it unless Pi failed within 250 ms), so
  -- what Pi printed can still be read and the worker shows as exited until it is closed.
  local layout = { block = {
    flavor = TERM .. ".shell", label = label(a.name, a.owner),
    options = { command = a.command, exit = { on_completion = false } },
  } }
  local r = call("session.new_window", { session_id = sid, window_label = a.name, layout = layout, focus = false })
  local block_id = r.block_ids[1]
  -- Pi failing at start leaves its block open; report it, with what it printed, instead of a
  -- silent dead worker.
  rex.sleep(2.5)
  local p = exited(sid, block_id)
  if p then
    local out = tail(sid, block_id)
    rex.call("block.close", { session_id = sid, block_id = block_id })
    error("worker exited at once (" .. tostring(p.error or p.exit_code) .. ")" .. (out ~= "" and (":\n" .. out) or ""), 0)
  end
  return { session_id = sid, block_id = block_id }
end

if a.op == "send" then
  local sid, block_id = find(a.session, a.name)
  if exited(sid, block_id) then error("worker " .. a.name .. " is not running (its Pi has exited)", 0) end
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
  local exit, out = probe(sid, { "sh", "-c", script, "sh", a.pi_session, tostring(a.bytes or 200000) }, ".read")
  if not exit then error("reading the session file timed out", 0) end
  local base64 = out:match("@@BEGIN%s(.-)@@END")
  if not base64 then error("no Pi session file for " .. a.pi_session, 0) end
  local rec = status(sid, worker_block)
  local state = exited(sid, worker_block) and "exited" or rec.state or "none"
  return { base64 = base64, state = state, kind = rec.kind, msg = rec.msg }
end

if a.op == "close" then
  local sid, block_id = find(a.session, a.name)
  call("block.close", { session_id = sid, block_id = block_id })
  -- Closing a session's last worker leaves an empty session behind; remove it.
  if #blocks_of(sid) == 0 then rex.call("session.destroy", { session_id = sid }) end
  return { closed = true }
end

-- Make the caller the owner of a worker another Pi session owns (one started before /new, /resume or
-- a fork). The watchers see the relabel and move the worker to its new owner.
if a.op == "adopt" then
  local sid, block_id, owner = find(a.session, a.name, true)
  if owner ~= a.owner then
    call("session.set_block_label", { session_id = sid, block_id = block_id, label = label(a.name, a.owner) })
  end
  return { previous_owner = owner }
end

error("unknown op: " .. tostring(a.op), 0)
