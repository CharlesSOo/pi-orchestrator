// Reads pi-subagents' files about async runs: status.json, events.jsonl and the workers' session files.
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { timeBreakdown, type Timing } from "./worker-timing.ts";

interface Step { agent?: string; label?: string; sessionFile?: string; startedAt?: number; endedAt?: number }
export interface RunStatus {
  runId: string;
  /** The session file of the orchestrator that started the run. */
  sessionId?: string;
  state: string;
  pid?: number;
  startedAt: number;
  endedAt?: number;
  lastUpdate?: number;
  steps?: Step[];
}

export const isLive = (s: RunStatus) => s.state === "running" || s.state === "queued";

export function runsDir(): string {
  const root = process.env.PI_SUBAGENTS_TEMP_ROOT?.trim() || join(tmpdir(), `pi-subagents-uid-${process.getuid?.()}`);
  return join(root, "async-subagent-runs");
}

export function readStatus(runDir: string): RunStatus | undefined {
  try { return JSON.parse(readFileSync(join(runDir, "status.json"), "utf8")); } catch { return undefined; }
}

/** The run directory for a run id or the start of one. */
export function findRun(id: string, dir = runsDir()): string {
  const names = readdirSync(dir).filter((n) => n.startsWith(id));
  if (names.length !== 1) throw new Error(names.length ? `${id} matches ${names.length} runs` : `no run ${id} in ${dir}`);
  return join(dir, names[0]!);
}

/**
 * The timing of each worker in a run, from the run's own start: a resumed worker's session file also holds its
 * earlier runs.
 */
export function runTimings(status: RunStatus, since?: number, now = Date.now()): { label: string; timing: Timing }[] {
  return (status.steps ?? []).filter((s) => s.sessionFile).map((s) => ({
    label: s.label ?? s.agent ?? "worker",
    timing: timeBreakdown(readFileSync(s.sessionFile!, "utf8"), {
      since: Math.max(s.startedAt ?? status.startedAt, since ?? 0),
      until: s.endedAt ?? (isLive(status) ? now : status.endedAt ?? status.lastUpdate),
    }),
  }));
}

/** Whole lines added to `file` after byte `offset`, and the offset to continue from. */
export function readNewLines(file: string, offset: number): { lines: string[]; offset: number } {
  let fd: number;
  try { fd = openSync(file, "r"); } catch { return { lines: [], offset }; }
  try {
    const buffer = Buffer.alloc(Math.max(0, fstatSync(fd).size - offset));
    const read = readSync(fd, buffer, 0, buffer.length, offset);
    const end = buffer.subarray(0, read).lastIndexOf(10) + 1;
    return { lines: buffer.toString("utf8", 0, end).split("\n").filter(Boolean), offset: offset + end };
  } finally {
    closeSync(fd);
  }
}
