// Pure logic behind bin/worker-timing and extensions/worker-timing.ts: where a worker's time went, and which of its
// commands is running long without output. No I/O here.

const KINDS = ["browser", "tests", "ssh", "wait", "other"] as const;
export type Kind = (typeof KINDS)[number];

export interface SlowCommand {
  ms: number;
  /** Epoch ms. */
  start: number;
  command: string;
  kind: Kind;
  /** Other calls sent in the same batch. */
  parallel: number;
  /** Still running at the end of the window. */
  open: boolean;
}

export interface Timing {
  modelMs: number;
  toolMs: number;
  idleMs: number;
  byKind: Record<Kind, number>;
  slowest: SlowCommand[];
}

/** A time window in epoch ms. Without `until` it ends at the last message. */
export interface Window {
  since?: number;
  until?: number;
}

const COMMAND_CHARS = 100;

interface Call { id: string; name: string; args: Record<string, unknown> }

export function commandText(name: string, args: Record<string, unknown> | undefined): string {
  const text = typeof args?.command === "string" ? args.command : `${name} ${JSON.stringify(args ?? {})}`;
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > COMMAND_CHARS ? `${line.slice(0, COMMAND_CHARS)}…` : line;
}

/** Coarse, from the command's text. The first match wins, so a browser check run over ssh counts as browser. */
export function kindOf(name: string, args: Record<string, unknown> | undefined): Kind {
  if (/browser|chrome|screenshot|playwright/i.test(name)) return "browser";
  if (name === "contact_supervisor") return "wait";
  const command = typeof args?.command === "string" ? args.command : "";
  if (/playwright|puppeteer|chromium|google-chrome|screenshot|agent-browser/i.test(command)) return "browser";
  if (/\b(vitest|jest|pytest|tsc|typecheck|eslint)\b|\b(npm|pnpm|yarn|bun|go|cargo|make)\s+(run\s+)?(test|lint|check)\b/.test(command)) return "tests";
  if (/\b(ssh|scp|rsync)\s/.test(command)) return "ssh";
  if (/\bsleep\s+[\d.$]|\bwait\b/.test(command)) return "wait";
  return "other";
}

/**
 * Split a Pi session file into model, tool and idle time. A gap belongs to whatever the worker was waiting for when
 * it began: after an assistant message with tool calls, the tools; after one without, the next message (idle);
 * otherwise the model. Tools sent together count once. Pi can write all their results when the last one ends, so the
 * batch goes to the call that finished last, or on a tie to the first one with a recognised kind.
 */
export function timeBreakdown(jsonl: string, window: Window = {}): Timing {
  const since = window.since ?? -Infinity;
  const until = window.until ?? Infinity;
  const timing: Timing = { modelMs: 0, toolMs: 0, idleMs: 0, byKind: { browser: 0, tests: 0, ssh: 0, wait: 0, other: 0 }, slowest: [] };
  const commands: SlowCommand[] = [];

  let phase: "model" | "tool" | "idle" = "idle";
  let mark: number | undefined;
  let batch: { start: number; calls: Call[]; ended: Map<string, number> } | undefined;

  const advance = (to: number) => {
    if (mark !== undefined) timing[`${phase}Ms`] += Math.max(0, Math.min(to, until) - Math.max(mark, since));
    mark = to;
  };
  const closeBatch = (end: number) => {
    if (!batch) return;
    const { calls, ended, start } = batch;
    batch = undefined;
    const ms = Math.min(end, until) - Math.max(start, since);
    if (ms <= 0) return;
    const finish = (c: Call) => ended.get(c.id) ?? Infinity;
    const latest = Math.max(...calls.map(finish));
    const last = calls.filter((c) => finish(c) === latest || latest - finish(c) < 50);
    const call = last.find((c) => kindOf(c.name, c.args) !== "other") ?? last[0]!;
    const kind = kindOf(call.name, call.args);
    timing.byKind[kind] += ms;
    commands.push({ ms, start, command: commandText(call.name, call.args), kind, parallel: calls.length - 1, open: latest === Infinity });
  };

  for (const line of jsonl.split("\n")) {
    if (!line) continue;
    let row: any;
    try { row = JSON.parse(line); } catch { continue; } // the last line of a live file can be half written
    const at = Date.parse(row?.timestamp);
    const role = row?.type === "custom_message" ? "user" : row?.type === "message" ? row.message?.role : undefined;
    if (Number.isNaN(at) || (role !== "assistant" && role !== "toolResult" && role !== "user")) continue;
    if (at > until) break;

    if (role === "assistant") {
      // The model can answer without a message before it, for example on a retry: that gap is not idle.
      if (phase === "idle") phase = "model";
      advance(at);
      closeBatch(at);
      const stopped = row.message.stopReason === "aborted" || row.message.stopReason === "error";
      const content: any[] = Array.isArray(row.message.content) ? row.message.content : [];
      const calls: Call[] = stopped ? [] : content
        .filter((b) => b?.type === "toolCall" || b?.type === "tool_use")
        .map((b) => ({ id: b.id, name: b.name, args: b.arguments ?? b.input ?? {} }));
      if (calls.length) batch = { start: at, calls, ended: new Map() };
      phase = calls.length ? "tool" : "idle";
    } else {
      advance(at);
      if (role === "toolResult") batch?.ended.set(row.message.toolCallId, at);
      if (batch && batch.calls.every((c) => batch!.ended.has(c.id))) closeBatch(at);
      phase = batch ? "tool" : "model";
    }
  }
  if (window.until !== undefined) {
    advance(until);
    closeBatch(until);
  }
  timing.slowest = commands.sort((a, b) => b.ms - a.ms).slice(0, 3);
  return timing;
}

export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  if (s < 60) return `${s}s`;
  return s < 3600 ? `${Math.floor(s / 60)}m${two(s % 60)}s` : `${Math.floor(s / 3600)}h${two(Math.floor((s % 3600) / 60))}m`;
}

const kindsByTime = (t: Timing) => KINDS.filter((k) => t.byKind[k] >= 500).sort((a, b) => t.byKind[b] - t.byKind[a]);

/** One line for the completion notice. */
export function timingLine(t: Timing): string {
  const kinds = kindsByTime(t).map((k) => `${k} ${duration(t.byKind[k])}`).join(", ");
  const idle = t.idleMs >= 60_000 ? ` · ${duration(t.idleMs)} idle` : "";
  const slowest = t.slowest[0] ? ` · slowest ${duration(t.slowest[0].ms)}` : "";
  return `timing: ${duration(t.modelMs)} model · ${duration(t.toolMs)} tools${kinds ? ` (${kinds})` : ""}${idle}${slowest}`;
}

/** The table bin/worker-timing prints. */
export function timingTable(t: Timing): string {
  const row = (name: string, ms: number) => `${name.padEnd(12)}${duration(ms).padStart(8)}`;
  const lines = [row("model", t.modelMs), row("tools", t.toolMs), ...kindsByTime(t).map((k) => row(`  ${k}`, t.byKind[k])), row("idle", t.idleMs)];
  if (t.slowest.length) lines.push("", "slowest commands");
  for (const c of t.slowest) {
    const extra = [c.parallel ? `+${c.parallel} parallel` : "", c.open ? "no result yet" : ""].filter(Boolean).join(", ");
    lines.push(`${duration(c.ms).padStart(8)}  ${new Date(c.start).toISOString().slice(11, 19)}Z  ${c.kind}${extra ? ` (${extra})` : ""}  ${c.command}`);
  }
  return lines.join("\n");
}

export interface OpenCall { name: string; command: string; start: number; lastOutput: number; warned: boolean }

/** Apply new lines of a run's events.jsonl to its open tool calls. */
export function trackCalls(open: Map<string, OpenCall>, lines: string[]): void {
  for (const line of lines) {
    if (!line.startsWith(`{"type":"tool_execution_`)) continue; // skips parsing the large message events
    let event: any;
    try { event = JSON.parse(line); } catch { continue; }
    const { toolCallId: id, observedAt: at } = event;
    if (typeof id !== "string" || typeof at !== "number") continue;
    if (event.type === "tool_execution_start") {
      open.set(id, { name: event.toolName, command: commandText(event.toolName, event.args), start: at, lastOutput: at, warned: false });
    } else if (event.type === "tool_execution_end") {
      open.delete(id);
    } else {
      const call = open.get(id);
      if (call) call.lastOutput = at;
    }
  }
}

/** Calls silent for `quietMs`, each returned once. A question to the orchestrator is not a slow command. */
export function newlyQuiet(open: Map<string, OpenCall>, now: number, quietMs: number): OpenCall[] {
  const quiet = [...open.values()].filter((c) => !c.warned && c.name !== "contact_supervisor" && now - c.lastOutput >= quietMs);
  for (const c of quiet) c.warned = true;
  return quiet;
}
