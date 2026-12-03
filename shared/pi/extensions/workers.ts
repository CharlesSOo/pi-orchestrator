// Orchestrator tools: start Pi workers in Rex sessions and follow them.
// Active only when the working folder has a workers.json (see README). The Rex side lives in
// shared/rex/*.lua; this file only maps tools to those scripts and relays status changes.
// Each worker belongs to the Pi session that spawned it (its ID at the time of the call). Tools,
// the status count and "Worker update" messages cover only the current session's workers; Rex
// enforces that (workers.lua, watch.lua). Pi reloads itself when this package changes (self-reload.ts).
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { selfReload } from "./self-reload.ts";

interface Host {
  /** Rex host label. Absent means this machine. */
  rex?: string;
  /** Folder that holds the projects on that host. */
  root: string;
}

interface Config {
  /** Short area name; Rex sessions are labelled `<area>/<project>`. */
  area: string;
  /** The worker Pi's model, in `provider/id` form. */
  model: string;
  /** Where workers may run. The first entry is the default. */
  hosts: Record<string, Host>;
  /** Project name to folder under `root`. When present, only these projects are allowed. */
  projects?: Record<string, string>;
}

interface Status {
  session: string;
  name: string;
  state: string;
  kind?: string;
  msg?: string;
  /** The last lines the worker's terminal printed, sent when its Pi exits. */
  output?: string;
}

interface WatchEvent extends Partial<Status> {
  type: string;
  snapshot?: boolean;
}

const REX_DIR = fileURLToPath(new URL("../../rex/", import.meta.url));
/** This package's code and skills: a change to any of them reloads Pi. */
const PACKAGE_DIRS = [fileURLToPath(new URL("./", import.meta.url)), REX_DIR, fileURLToPath(new URL("../skills/", import.meta.url))];
/** States the orchestrator is told about. */
const NOTIFY = new Set(["done", "blocked", "error", "exited"]);
const WATCH_RESTART_MS = 15_000;
const NOTIFY_DEBOUNCE_MS = 1_500;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export default function (pi: ExtensionAPI) {
  const configPath = join(process.cwd(), "workers.json");
  if (!existsSync(configPath)) return;
  const config = JSON.parse(readFileSync(configPath, "utf8")) as Config;
  if (!config.model) throw new Error(`workers.json is missing "model" (the workers' model, as provider/id)`);
  const hostNames = Object.keys(config.hosts);
  const prefix = `${config.area}/`;
  selfReload(pi, PACKAGE_DIRS);

  const rexArgs = (host: Host, rest: string[]) => [...(host.rex ? ["-S", host.rex] : []), ...rest];

  async function rexDo<T>(host: Host, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const argv = rexArgs(host, ["--timeout", "30s", "do", join(REX_DIR, "workers.lua"), "--args", JSON.stringify(args)]);
    const r = await pi.exec("rex", argv, { signal, timeout: 60_000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().replace(/^Error: /, ""));
    return JSON.parse(r.stdout) as T;
  }

  function hostOf(name: string | undefined): [string, Host] {
    const key = name ?? hostNames[0];
    const host = config.hosts[key];
    if (!host) throw new Error(`Unknown host "${key}". Hosts: ${hostNames.join(", ")}`);
    return [key, host];
  }

  function folderOf(project: string): string {
    if (config.projects) {
      const folder = config.projects[project];
      if (!folder) throw new Error(`Unknown project "${project}". Projects: ${Object.keys(config.projects).join(", ")}`);
      return folder;
    }
    if (!/^[\w.-]+$/.test(project) || project.startsWith(".")) throw new Error(`"${project}" is not a project folder name`);
    return project;
  }

  /** Worker IDs look like `server:myproject/fix-login-a1b2`. */
  function parseId(id: string) {
    const m = /^([^:]+):([^/]+)\/(.+)$/.exec(id);
    if (!m) throw new Error(`"${id}" is not a worker ID (host:project/name)`);
    const [hostKey, host] = hostOf(m[1]);
    return { hostKey, host, project: m[2], name: m[3], session: prefix + m[2] };
  }

  const workerId = (hostKey: string, session: string, name: string) => `${hostKey}:${session.slice(prefix.length)}/${name}`;
  const piSession = (project: string, name: string) => slug(`${config.area}-${project}-${name}`);
  const text = (t: string) => ({ content: [{ type: "text" as const, text: t }], details: {} });
  const describe = (s: Pick<Status, "state" | "kind" | "msg">) =>
    s.state + (s.kind ? ` (${s.kind})` : "") + (s.msg ? `: ${s.msg}` : "");
  /** The owner identity: the current Pi session's ID. /new, /resume and fork start a new extension instance. */
  const owner = (c: ExtensionContext) => c.sessionManager.getSessionId();

  pi.registerTool({
    name: "worker_spawn",
    label: "Spawn Worker",
    description:
      `Start a Pi worker on a task in its own Rex tab, in the project's folder. Hosts: ${hostNames.join(", ")} ` +
      `(default ${hostNames[0]}). The worker starts with no context from this conversation.`,
    promptSnippet: "Start a Pi worker on a task in a project folder",
    promptGuidelines: [
      "Use worker_spawn for work in a project: changing code, running builds, tests or deploys, long jobs. Do that through workers instead of in this session.",
      "Do not use worker_spawn to look something up or answer a question when a skill or tool in this session can do it (research skills, MCP servers, notes, mail). When the user names a skill or tool, use that one.",
      "Write the worker_spawn task as a full brief: goal, relevant files or facts, constraints, and what to report back. The worker knows nothing else.",
      "After worker_spawn, end your turn. A message arrives when the worker finishes, fails, or needs input; then read it with worker_result.",
    ],
    parameters: Type.Object({
      project: Type.String({ description: "Project name" }),
      task: Type.String({ description: "The full brief for the worker" }),
      host: Type.Optional(Type.String({ description: `One of: ${hostNames.join(", ")}` })),
      name: Type.Optional(Type.String({ description: "Short label for the worker, a few words" })),
    }),
    async execute(_id, params, signal, _onUpdate, c) {
      const [hostKey, host] = hostOf(params.host);
      const folder = folderOf(params.project);
      const base = slug(params.name ?? params.task.split(/\s+/).slice(0, 4).join(" ")).slice(0, 32) || "worker";
      const name = `${base}-${randomBytes(2).toString("hex")}`;
      const dir = `${host.root}/${folder}`;
      const command = [
        "sh", "-c", 'cd -- "$1" || exit 1; shift; exec pi "$@"', "sh", dir,
        "--model", config.model, "--name", `${params.project}/${name}`, "--session-id", piSession(params.project, name),
        params.task,
      ];
      await rexDo(host, { op: "spawn", session: prefix + params.project, name, owner: owner(c), dir, command }, signal);
      return text(`Started ${workerId(hostKey, prefix + params.project, name)} in ${dir}.`);
    },
  });

  pi.registerTool({
    name: "worker_list",
    label: "List Workers",
    description: "List the workers this session started, on every host, with their status (working, done, blocked, error, idle).",
    parameters: Type.Object({}),
    async execute(_id, _params, signal, _onUpdate, c) {
      const lines = await Promise.all(
        Object.entries(config.hosts).map(async ([hostKey, host]) => {
          try {
            const { workers } = await rexDo<{ workers: Status[] }>(host, { op: "list", prefix, owner: owner(c) }, signal);
            // Rex's JSON encodes an empty Lua table as {}, not [].
            return (Array.isArray(workers) ? workers : []).map((w) => `${workerId(hostKey, w.session, w.name)}  ${describe(w)}`);
          } catch (e) {
            return [`${hostKey}: unreachable (${(e as Error).message})`];
          }
        }),
      );
      return text(lines.flat().join("\n") || "No workers.");
    },
  });

  pi.registerTool({
    name: "worker_send",
    label: "Message Worker",
    description: "Send a message to a worker: an answer to its question, a correction, or a follow-up task.",
    parameters: Type.Object({
      worker: Type.String({ description: "Worker ID, as host:project/name" }),
      message: Type.String(),
    }),
    async execute(_id, params, signal, _onUpdate, c) {
      const w = parseId(params.worker);
      await rexDo(w.host, { op: "send", session: w.session, name: w.name, owner: owner(c), text: params.message }, signal);
      return text(`Sent to ${params.worker}.`);
    },
  });

  pi.registerTool({
    name: "worker_result",
    label: "Worker Result",
    description: "Get a worker's status and its latest reply, read from its Pi session.",
    parameters: Type.Object({ worker: Type.String({ description: "Worker ID, as host:project/name" }) }),
    async execute(_id, params, signal, _onUpdate, c) {
      const w = parseId(params.worker);
      const r = await rexDo<Status & { base64: string }>(
        w.host,
        { op: "result", session: w.session, name: w.name, owner: owner(c), pi_session: piSession(w.project, w.name) },
        signal,
      );
      // The first line may be cut off by the byte limit, so lines that fail to parse are skipped.
      const entries = Buffer.from(r.base64.replace(/\s+/g, ""), "base64").toString("utf8").split("\n");
      let reply: string | undefined;
      for (let i = entries.length - 1; i >= 0 && reply === undefined; i--) {
        try {
          const message = JSON.parse(entries[i]).message;
          if (message?.role !== "assistant") continue;
          const parts = (message.content as { type: string; text?: string }[]).filter((c) => c.type === "text");
          if (parts.length) reply = parts.map((c) => c.text).join("\n");
        } catch {}
      }
      return text(`Status: ${describe(r)}\n\n${reply ?? "(no reply yet)"}`);
    },
  });

  pi.registerTool({
    name: "worker_close",
    label: "Close Worker",
    description: "Close a worker's tab and end its Pi. Use it once the worker's result has been read and nothing more is needed from it.",
    parameters: Type.Object({ worker: Type.String({ description: "Worker ID, as host:project/name" }) }),
    async execute(_id, params, signal, _onUpdate, c) {
      const w = parseId(params.worker);
      await rexDo(w.host, { op: "close", session: w.session, name: w.name, owner: owner(c) }, signal);
      return text(`Closed ${params.worker}.`);
    },
  });

  // Watcher: one long-lived `rex do --all watch.lua` per host prints status changes of this
  // session's workers as JSON lines. Rex filters by owner; every line here is ours.
  const watchers = new Map<string, ChildProcess>();
  const states = new Map<string, string>();
  let ctx: ExtensionContext | undefined;
  let me = "";
  let pending: string[] = [];
  let flushTimer: NodeJS.Timeout | undefined;
  let stopped = false;

  function flush() {
    flushTimer = undefined;
    if (!ctx || !pending.length) return;
    const message = `Worker update:\n${pending.join("\n")}`;
    pending = [];
    pi.sendUserMessage(message, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
  }

  function showCounts() {
    if (!ctx) return;
    const counts = new Map<string, number>();
    for (const s of states.values()) counts.set(s, (counts.get(s) ?? 0) + 1);
    const summary = [...counts].map(([s, n]) => `${n} ${s}`).join(", ");
    ctx.ui.setStatus("workers", summary ? `workers: ${summary}` : undefined);
  }

  function onLine(hostKey: string, line: string) {
    let ev: WatchEvent;
    try {
      ev = JSON.parse(line);
    } catch {
      return; // rex prints a plain "listening" line too
    }
    if (!ev.session || !ev.name) return;
    const id = workerId(hostKey, ev.session, ev.name);
    const before = states.get(id);
    let note: string | undefined;
    if (ev.type === "closed") {
      states.delete(id);
      if (before && before !== "done") note = `${id} closed while ${before}`;
    } else if (ev.type === "status" && ev.state) {
      states.set(id, ev.state);
      // A snapshot of a worker not seen before is the starting point, not a change.
      const changed = before !== ev.state && !(ev.snapshot && before === undefined);
      if (changed && NOTIFY.has(ev.state)) {
        note = `${id} ${describe(ev as Status)}`;
        if (ev.output) note += `\n${ev.output.replace(/^/gm, "    ")}`;
      }
    }
    showCounts();
    if (!note) return;
    pending.push(note);
    flushTimer ??= setTimeout(flush, NOTIFY_DEBOUNCE_MS);
  }

  function watch(hostKey: string, host: Host) {
    if (stopped) return;
    const child = spawn("rex", rexArgs(host, ["do", "--all", join(REX_DIR, "watch.lua"), `prefix=${prefix}`, `owner=${me}`]), {
      stdio: ["ignore", "pipe", "ignore"],
    });
    watchers.set(hostKey, child);
    let buffer = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) onLine(hostKey, line);
    });
    child.on("error", () => {});
    // The connection drops when this machine sleeps or the host restarts; reconnect and diff the snapshot.
    child.on("exit", () => setTimeout(() => watch(hostKey, host), WATCH_RESTART_MS).unref());
  }

  // Fired once per instance: /new, /resume, fork and /reload shut this instance down and start a
  // new one, which watches with its own session ID.
  pi.on("session_start", (_event, context) => {
    ctx = context;
    me = owner(context);
    showCounts();
    for (const [hostKey, host] of Object.entries(config.hosts)) watch(hostKey, host);
  });

  pi.on("session_shutdown", () => {
    stopped = true;
    clearTimeout(flushTimer);
    for (const child of watchers.values()) child.kill();
    watchers.clear();
  });
}
