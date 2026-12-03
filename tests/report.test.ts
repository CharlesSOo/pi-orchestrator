// The pure parts: worker IDs, watcher lines and the status bar (report.ts).
import { describe, expect, test } from "bun:test";
import { applyWatchEvent, parseWatchLine, parseWorkerId, statusText, workerId, workerPiSession } from "../shared/pi/extensions/report.ts";

test("worker IDs and Pi session IDs", () => {
  expect(workerId("proj", "fix-a1b2")).toBe("proj/fix-a1b2");
  expect(parseWorkerId("proj/fix-a1b2")).toEqual({ project: "proj", name: "fix-a1b2" });
  expect(() => parseWorkerId("fix")).toThrow(`"fix" is not a worker ID (project/name)`);
  expect(workerPiSession("sc", "My Proj", "fix-a1b2")).toBe("sc-my-proj-fix-a1b2");
});

describe("watcher lines", () => {
  test("only JSON objects with a type are events", () => {
    expect(parseWatchLine("listening: 3 handlers")).toBeUndefined();
    expect(parseWatchLine("42")).toBeUndefined();
    expect(parseWatchLine('{"type":"ready"}')).toEqual({ type: "ready" });
  });

  test("notes for changes the orchestrator should hear about", () => {
    const states = new Map<string, string>();
    // A snapshot of an unseen worker is the starting point.
    expect(applyWatchEvent(states, "w", { type: "status", snapshot: true, state: "blocked" })).toBeUndefined();
    expect(applyWatchEvent(states, "w", { type: "status", state: "working" })).toBeUndefined();
    expect(applyWatchEvent(states, "w", { type: "status", state: "done", kind: "x", msg: "ok" })).toBe("w done (x): ok");
    expect(applyWatchEvent(states, "w", { type: "status", state: "done" })).toBeUndefined();
    expect(applyWatchEvent(states, "e", { type: "status", state: "exited", msg: "exit 1", output: "a\nb" })).toBe("e exited: exit 1\n    a\n    b");
    expect(applyWatchEvent(states, "w", { type: "closed" })).toBeUndefined(); // closed when done
    expect(applyWatchEvent(states, "e", { type: "closed" })).toBe("e closed while exited");
    expect(states.size).toBe(0);
  });
});

test("the status bar: counts, and a marker while the watcher is down", () => {
  expect(statusText([], false)).toBeUndefined();
  expect(statusText(["done", "working", "done"], false)).toBe("workers: 2 done, 1 working");
  expect(statusText(["done"], true)).toBe("workers: 1 done · watcher down");
  expect(statusText([], true)).toBe("workers: watcher down");
});
