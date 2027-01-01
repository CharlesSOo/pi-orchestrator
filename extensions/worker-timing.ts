// Tells the orchestrator when a worker is slow, in an orchestrator folder only:
// - a one-line time breakdown on each "Background task completed" notice;
// - a notice, once per command, when a worker's command has been silent for `longCommandSeconds` (orchestrator.json).
// The logic is in src/worker-timing.ts. It reads pi-subagents' files and the notice it sends, and changes neither.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { parseConfig } from "../src/rules.ts";
import { isLive, readNewLines, readStatus, runsDir, runTimings, type RunStatus } from "../src/worker-runs.ts";
import { duration, newlyQuiet, timingLine, trackCalls, type OpenCall } from "../src/worker-timing.ts";

const TICK_MS = 15_000;

/** Timing lines for the runs a completion notice reports. Runs whose files are gone are left out. */
export function noticeTiming(runs: { asyncDir?: string }[]): string {
  const lines: string[] = [];
  for (const { asyncDir } of runs) {
    const status = asyncDir ? readStatus(asyncDir) : undefined;
    if (!status) continue;
    try {
      const timings = runTimings(status);
      const several = runs.length > 1 || timings.length > 1;
      for (const { label, timing } of timings) lines.push(several ? `${label}: ${timingLine(timing)}` : timingLine(timing));
    } catch { /* the session file is gone */ }
  }
  return lines.join("\n");
}

function alive(pid: number | undefined): boolean {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** Returns a check that gives the text of each new long-command notice for the live runs `sessionFile` started. */
export function longCommandWatcher(dir: string, sessionFile: string, quietMs: number): (now: number) => string[] {
  const skip = new Set<string>();
  const runs = new Map<string, { offset: number; open: Map<string, OpenCall> }>();
  return (now) => {
    const notices: string[] = [];
    let names: string[];
    try { names = readdirSync(dir); } catch { return notices; }
    for (const name of names) {
      if (skip.has(name)) continue;
      const status: RunStatus | undefined = readStatus(join(dir, name));
      if (!status) continue; // not written yet
      if (status.sessionId !== sessionFile || !isLive(status)) {
        skip.add(name); // a run never changes owner, and resuming a finished one makes a new run
        runs.delete(name);
        continue;
      }
      if (!alive(status.pid)) continue;
      const run = runs.get(name) ?? { offset: 0, open: new Map<string, OpenCall>() };
      runs.set(name, run);
      const added = readNewLines(join(dir, name, "events.jsonl"), run.offset);
      run.offset = added.offset;
      trackCalls(run.open, added.lines);
      const worker = status.steps?.[0]?.label ?? status.steps?.[0]?.agent ?? "worker";
      for (const call of newlyQuiet(run.open, now, quietMs)) {
        // Pi sends an empty update as a command starts, so output within a second of the start does not count.
        const silent = call.lastOutput - call.start < 1000 ? "with no output" : `with no output for the last ${duration(now - call.lastOutput)}`;
        notices.push(`worker "${worker}" (run ${name}): a command has run ${duration(now - call.start)} ${silent}: ${call.command}`);
      }
    }
    return notices;
  };
}

export default function (pi: ExtensionAPI) {
  const configPath = join(process.cwd(), "orchestrator.json");
  if (!existsSync(configPath)) return;
  const quietMs = (parseConfig(readFileSync(configPath, "utf8")).longCommandSeconds ?? 180) * 1000;

  // pi-subagents finds a notice in the session by its exact text, and sends it again when the text differs. So the
  // timing is saved in the notice's details, and added to the text only in what the model reads.
  pi.on("message_end", (event) => {
    const message = event.message;
    if (message.role !== "custom" || message.customType !== "subagent-notify") return;
    const details = message.details as { runs?: { asyncDir?: string }[] } | undefined;
    if (!Array.isArray(details?.runs)) return;
    const timing = noticeTiming(details.runs);
    if (timing) return { message: { ...message, details: { ...details, timing } } };
  });
  pi.on("context", (event) => ({
    messages: event.messages.map((message) => {
      if (message.role !== "custom" || message.customType !== "subagent-notify" || typeof message.content !== "string") return message;
      const timing = (message.details as { timing?: string } | undefined)?.timing;
      return timing ? { ...message, content: `${message.content}\n\n${timing}` } : message;
    }),
  }));

  if (!quietMs) return;
  let timer: ReturnType<typeof setInterval> | undefined;
  pi.on("session_start", (_event, ctx) => {
    clearInterval(timer);
    const sessionFile = ctx.sessionManager.getSessionFile();
    if (!sessionFile) return;
    const check = longCommandWatcher(runsDir(), sessionFile, quietMs);
    timer = setInterval(() => {
      const notices = check(Date.now());
      if (!notices.length) return;
      // Like pi-subagents' own "needs attention" notice, this wakes an idle orchestrator.
      pi.sendMessage({ customType: "worker-long-command", content: notices.join("\n"), display: true }, { triggerTurn: true });
    }, TICK_MS);
    timer.unref?.();
  });
  pi.on("session_shutdown", () => clearInterval(timer));
}
