// Pure logic behind the workers extension: watcher lines to state changes and notes, watcher
// health, the status bar text, worker_list lines and the worker_doctor report. No I/O here.
import { shortOwner, workerId } from "./protocol.ts";

export interface Status {
  session: string;
  name: string;
  state: string;
  kind?: string;
  msg?: string;
  /** The last lines the worker's terminal printed, sent when its Pi exits. */
  output?: string;
  /** The owning Pi session's ID (workers.lua list). */
  owner?: string;
}

export interface WatchEvent extends Partial<Status> {
  /** status, closed, disowned (adopted by another session), or ready (after the opening snapshot). */
  type: string;
  snapshot?: boolean;
}

/** States the orchestrator is told about. */
const NOTIFY = new Set(["done", "blocked", "error", "exited"]);

export const describe = (s: Pick<Status, "state" | "kind" | "msg">) =>
  s.state + (s.kind ? ` (${s.kind})` : "") + (s.msg ? `: ${s.msg}` : "");

/** A watch.lua line as an event, or undefined for anything else (rex prints a plain "listening" line too). */
export function parseWatchLine(line: string): WatchEvent | undefined {
  try {
    const ev = JSON.parse(line);
    return ev && typeof ev === "object" && typeof ev.type === "string" ? ev : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Apply a worker's event to `states` (worker ID to state). Returns the note for the orchestrator,
 * if the change is one it should hear about.
 */
export function applyWatchEvent(states: Map<string, string>, id: string, ev: WatchEvent): string | undefined {
  const before = states.get(id);
  if (ev.type === "closed") {
    states.delete(id);
    if (before && before !== "done") return `${id} closed while ${before}`;
  } else if (ev.type === "disowned") {
    states.delete(id);
    if (before) return `${id} was adopted by another Pi session; it is no longer this session's worker`;
  } else if (ev.type === "status" && ev.state) {
    states.set(id, ev.state);
    // A snapshot of a worker not seen before is the starting point, not a change.
    const changed = before !== ev.state && !(ev.snapshot && before === undefined);
    if (changed && NOTIFY.has(ev.state)) {
      const note = `${id} ${describe(ev as Status)}`;
      return ev.output ? `${note}\n${ev.output.replace(/^/gm, "    ")}` : note;
    }
  }
  return undefined;
}

/**
 * One host's watcher. connecting: started, no ready line yet, never failed. connected: printed its
 * ready line. down: exited (or never started); it stays down through retries until a ready line.
 */
export interface WatcherHealth {
  state: "connecting" | "connected" | "down";
  /** When it entered that state. */
  since: number;
  lastLineAt?: number;
  /** Why it last went down: its last stderr line, or how it exited. */
  lastError?: string;
}

export function watcherStarted(h: WatcherHealth | undefined, now: number): WatcherHealth {
  return h?.state === "down" ? h : { state: "connecting", since: now, lastLineAt: h?.lastLineAt };
}

export function watcherLine(h: WatcherHealth, ev: WatchEvent | undefined, now: number): WatcherHealth {
  if (ev?.type === "ready") return { state: "connected", since: now, lastLineAt: now };
  return { ...h, lastLineAt: now };
}

export function watcherExited(h: WatcherHealth, error: string, now: number): WatcherHealth {
  return { state: "down", since: h.state === "down" ? h.since : now, lastLineAt: h.lastLineAt, lastError: error };
}

/** What a watcher that ended reports: its last stderr line, or how it exited. */
export function exitReason(stderr: string, code: number | null, signal: string | null): string {
  const last = stderr
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .pop();
  if (last) return last;
  return code !== null ? `exited with code ${code}` : `stopped by ${signal}`;
}

/** The status bar: worker counts by state, and every host whose watcher is down. */
export function statusText(states: Iterable<string>, watchers: Iterable<[string, WatcherHealth]>): string | undefined {
  const counts = new Map<string, number>();
  for (const s of states) counts.set(s, (counts.get(s) ?? 0) + 1);
  const parts: string[] = [];
  if (counts.size) parts.push([...counts].map(([s, n]) => `${n} ${s}`).join(", "));
  const down = [...watchers].filter(([, h]) => h.state === "down").map(([host]) => host);
  if (down.length) parts.push(`watcher down: ${down.join(", ")}`);
  return parts.length ? `workers: ${parts.join(" · ")}` : undefined;
}

/**
 * worker_list's lines for one host: this session's workers, then (when workers.lua was asked for
 * all) other sessions' workers, marked with a short form of their owner.
 */
export function listLines(hostKey: string, prefix: string, workers: Status[], me: string): string[] {
  const line = (w: Status) => `${workerId(hostKey, w.session.slice(prefix.length), w.name)}  ${describe(w)}`;
  const mine = workers.filter((w) => w.owner === me).map(line);
  const others = workers
    .filter((w) => w.owner !== me)
    .map((w) => `${line(w)}  [not this session's: owner ${shortOwner(w.owner ?? "?")}]`);
  return [...mine, ...others];
}

export const countOwners = (workers: Status[], me: string) => ({
  mine: workers.filter((w) => w.owner === me).length,
  others: workers.filter((w) => w.owner !== me).length,
});

/** argv as one line to paste into a shell. */
export const shellCommand = (argv: string[]) =>
  argv.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(" ");

export function formatAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h`;
}

type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface DoctorHost {
  host: string;
  /** The Rex host label, if not this machine. */
  rexHost?: string;
  reach: Outcome<{}>;
  /** Command that checks Rex by hand. */
  reachCheck: string;
  /** Undefined if no watcher was started (no session yet). */
  watcher?: WatcherHealth;
  watcherCheck: string;
  /** workers.lua list with all: proves the protocol version matches and counts the area's workers. */
  workers: Outcome<{ mine: number; others: number }>;
  workersCheck: string;
}

const indent = (text: string) => text.replace(/\n/g, "\n      ");

/** worker_doctor's report: one block per host, each line known or `unknown` with a command to check it. */
export function formatDoctor(hosts: DoctorHost[], protocol: number, area: string, now: number): string {
  return hosts
    .map((h) => {
      const lines = [`${h.host}${h.rexHost ? ` (rex -S ${h.rexHost})` : " (this machine)"}`];
      lines.push(h.reach.ok ? "  rex: reachable" : `  rex: unreachable: ${indent(h.reach.error)}\n    check: ${h.reachCheck}`);

      const w = h.watcher;
      const lastLine = w?.lastLineAt === undefined ? "never" : `${formatAge(now - w.lastLineAt)} ago`;
      if (!w) lines.push(`  watcher: unknown (not started)\n    check: ${h.watcherCheck}`);
      else if (w.state === "connected") lines.push(`  watcher: connected for ${formatAge(now - w.since)}, last line ${lastLine}`);
      else {
        const what = w.state === "down" ? `down for ${formatAge(now - w.since)}` : `connecting for ${formatAge(now - w.since)}`;
        const error = w.lastError ? `, last error: ${indent(w.lastError)}` : "";
        lines.push(`  watcher: ${what}, last line ${lastLine}${error}\n    check: ${h.watcherCheck}`);
      }

      if (h.workers.ok) {
        lines.push(`  protocol: ${protocol} (extension and Rex scripts agree)`);
        lines.push(`  workers: ${h.workers.mine} this session's, ${h.workers.others} of other sessions in ${area}`);
      } else {
        const check = `\n    check: ${h.workersCheck}`;
        lines.push(`  protocol: unknown (extension ${protocol}): ${indent(h.workers.error)}${check}`);
        lines.push(`  workers: unknown${check}`);
      }
      return lines.join("\n");
    })
    .join("\n\n");
}
