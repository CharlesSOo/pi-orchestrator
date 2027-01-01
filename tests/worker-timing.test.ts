import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import workerTiming, { longCommandWatcher, noticeTiming } from "../extensions/worker-timing.ts";
import { kindOf, timeBreakdown, timingLine, timingTable } from "../src/worker-timing.ts";

const fixture = join(import.meta.dir, "fixtures", "worker-session.jsonl");
const session = readFileSync(fixture, "utf8");
const at = (time: string) => Date.parse(`2027-01-01T${time}Z`);

test("time splits into model, tools by kind and idle, with the three slowest commands", () => {
  const t = timeBreakdown(session);
  expect([t.modelMs, t.toolMs, t.idleMs]).toEqual([57_000, 408_000, 300_000]);
  expect(t.byKind).toEqual({ browser: 368_000, tests: 30_000, ssh: 5_000, wait: 5_000, other: 0 });
  expect(t.slowest.map((c) => [c.ms, c.kind, c.parallel])).toEqual([[368_000, "browser", 0], [30_000, "tests", 1], [5_000, "ssh", 0]]);
  expect(t.slowest[0]!.start).toBe(at("10:01:00"));
  expect(t.slowest[0]!.command).toHaveLength(101);
  expect(timingLine(t)).toBe("timing: 57s model · 6m48s tools (browser 6m08s, tests 30s, ssh 5s, wait 5s) · 5m00s idle · slowest 6m08s");
  expect(timingTable(t)).toContain("   6m08s  10:01:00Z  browser  node shot.cjs # playwright");
});

test("a window clips the gaps at both ends and keeps a command that is still running", () => {
  const t = timeBreakdown(session, { since: at("10:00:50"), until: at("10:02:00") });
  expect([t.modelMs, t.toolMs, t.idleMs]).toEqual([10_000, 60_000, 0]);
  expect(t.slowest).toMatchObject([{ ms: 60_000, open: true }]);
});

test("a half-written last line is ignored", () => {
  expect(timeBreakdown(`${session}{"type":"mess`)).toEqual(timeBreakdown(session));
});

test("commands are sorted into kinds by what they run", () => {
  const kind = (command: string) => kindOf("bash", { command });
  expect(["ssh h 'node playwright.js'", "pnpm run test", "scp a h:b", "sleep 30", "git status"].map(kind)).toEqual(["browser", "tests", "ssh", "wait", "other"]);
  expect(kindOf("read", { path: "/tests/playwright.ts" })).toBe("other");
});

function makeRun(status: object) {
  const dir = mkdtempSync(join(tmpdir(), "worker-timing-"));
  const run = join(dir, "run-1");
  mkdirSync(run);
  writeFileSync(join(run, "status.json"), JSON.stringify({ runId: "run-1", sessionId: "/parent.jsonl", pid: process.pid, startedAt: at("10:12:00"), ...status }));
  return { dir, run };
}
const event = (type: string, id: string, observedAt: number, name = "bash") =>
  `${JSON.stringify({ type: `tool_execution_${type}`, toolCallId: id, toolName: name, args: { command: `run ${id}` }, observedAt })}\n`;

test("a completion notice is timed from its own run's start, and its text is changed only for the model", () => {
  const { run } = makeRun({ state: "complete", steps: [{ label: "job", sessionFile: fixture, startedAt: at("10:12:18"), endedAt: at("10:12:45") }] });
  const line = "timing: 17s model · 10s tools (ssh 5s, wait 5s) · slowest 5s";
  expect(noticeTiming([{ asyncDir: run }])).toBe(line);
  expect(noticeTiming([{ asyncDir: "/gone" }, {}])).toBe("");

  const handlers: Record<string, (event: any) => any> = {};
  const cwd = process.cwd();
  const folder = mkdtempSync(join(tmpdir(), "orchestrator-"));
  writeFileSync(join(folder, "orchestrator.json"), `{ "root": "/code" }`);
  try {
    process.chdir(folder);
    workerTiming({ on: (name: string, handler: any) => { handlers[name] = handler; } } as any);
  } finally {
    process.chdir(cwd);
  }
  const notice = { role: "custom", customType: "subagent-notify", content: "Done", details: { runs: [{ asyncDir: run }] } };
  const saved = handlers.message_end!({ message: notice }).message;
  expect(saved).toEqual({ ...notice, details: { ...notice.details, timing: line } });
  expect(handlers.context!({ messages: [saved] }).messages[0].content).toBe(`Done\n\n${line}`);
});

test("a command silent past the limit is reported once; output restarts the clock", () => {
  const { dir, run } = makeRun({ state: "running", steps: [{ label: "job" }] });
  const events = join(run, "events.jsonl");
  writeFileSync(events, event("start", "a", 0) + event("start", "q", 0, "contact_supervisor") + event("start", "b", 0) + event("end", "b", 1_000));
  const check = longCommandWatcher(dir, "/parent.jsonl", 60_000);
  expect(check(59_000)).toEqual([]);
  appendFileSync(events, event("update", "a", 30_000));
  expect(check(80_000)).toEqual([]);
  expect(check(95_000)).toEqual([`worker "job" (run run-1): a command has run 1m35s with no output for the last 1m05s: run a`]);
  expect(check(200_000)).toEqual([]);
  appendFileSync(events, event("start", "c", 200_000) + event("update", "c", 200_002));
  expect(check(265_000)).toEqual([`worker "job" (run run-1): a command has run 1m05s with no output: run c`]);
  expect(longCommandWatcher(dir, "/someone-else.jsonl", 60_000)(95_000)).toEqual([]);
});
