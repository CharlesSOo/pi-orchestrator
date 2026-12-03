// Pure logic behind the workers extension: worker IDs, watcher lines to state changes and notes,
// and the status bar text. No I/O here. The label format NAME@OWNER lives in shared/rex/*.lua.

export interface Status {
  session: string;
  name: string;
  state: string;
  kind?: string;
  msg?: string;
  /** The last lines the worker's terminal printed, sent when its Pi exits. */
  output?: string;
}

export interface WatchEvent extends Partial<Status> {
  /** status, closed, or ready (after the opening snapshot). */
  type: string;
  snapshot?: boolean;
}

/** A worker's ID, as tools take and show it: `myproject/fix-login-a1b2`. */
export const workerId = (project: string, name: string) => `${project}/${name}`;

export function parseWorkerId(id: string): { project: string; name: string } {
  const m = /^([^/]+)\/([^/]+)$/.exec(id);
  if (!m) throw new Error(`"${id}" is not a worker ID (project/name)`);
  return { project: m[1], name: m[2] };
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The worker Pi's session ID, `<area>-<project>-<name>`; worker_result finds its session file by it. */
export const workerPiSession = (area: string, project: string, name: string) => slug(`${area}-${project}-${name}`);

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

/** The status bar: worker counts by state, and a marker while the watcher is down. */
export function statusText(states: Iterable<string>, watcherDown: boolean): string | undefined {
  const counts = new Map<string, number>();
  for (const s of states) counts.set(s, (counts.get(s) ?? 0) + 1);
  const parts: string[] = [];
  if (counts.size) parts.push([...counts].map(([s, n]) => `${n} ${s}`).join(", "));
  if (watcherDown) parts.push("watcher down");
  return parts.length ? `workers: ${parts.join(" · ")}` : undefined;
}
