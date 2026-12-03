// The pure parts: wire formats (protocol.ts) and the watcher, status bar, list and doctor logic (report.ts).
import { describe, expect, test } from "bun:test";
import { PROTOCOL_VERSION, parseWorkerId, shortOwner, workerId, workerLabel, workerPiSession } from "../shared/pi/extensions/protocol.ts";
import {
  applyWatchEvent,
  countOwners,
  type DoctorHost,
  exitReason,
  formatAge,
  formatDoctor,
  listLines,
  parseWatchLine,
  shellCommand,
  statusText,
  type WatcherHealth,
  watcherExited,
  watcherLine,
  watcherStarted,
} from "../shared/pi/extensions/report.ts";

const UUID = "01a1fce4-479d-71fc-b8f7-20ec51546c8a";

describe("protocol", () => {
  test("worker IDs, labels and Pi session IDs", () => {
    expect(workerId("server", "proj", "fix-a1b2")).toBe("server:proj/fix-a1b2");
    expect(parseWorkerId("server:proj/fix-a1b2")).toEqual({ hostKey: "server", project: "proj", name: "fix-a1b2" });
    expect(() => parseWorkerId("server/fix")).toThrow(`"server/fix" is not a worker ID (host:project/name)`);
    expect(workerLabel("fix-a1b2", UUID)).toBe(`fix-a1b2@${UUID}`);
    expect(workerPiSession("sc", "My Proj", "fix-a1b2")).toBe("sc-my-proj-fix-a1b2");
    expect(PROTOCOL_VERSION).toBe(2);
  });

  test("the short owner is the end of a UUIDv7, whose start is a shared timestamp", () => {
    expect(shortOwner(UUID)).toBe("…51546c8a");
    expect(shortOwner("A")).toBe("A");
  });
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

  test("a disowned worker leaves this session's states", () => {
    const states = new Map([["w", "working"]]);
    expect(applyWatchEvent(states, "w", { type: "disowned" })).toBe(
      "w was adopted by another Pi session; it is no longer this session's worker",
    );
    expect(states.size).toBe(0);
    expect(applyWatchEvent(states, "w", { type: "disowned" })).toBeUndefined();
  });
});

describe("watcher health", () => {
  test("connecting, connected, down; down stays down through a retry until ready", () => {
    let h = watcherStarted(undefined, 0);
    expect(h).toEqual({ state: "connecting", since: 0, lastLineAt: undefined });
    h = watcherLine(h, undefined, 5); // the plain "listening" line
    expect(h).toEqual({ state: "connecting", since: 0, lastLineAt: 5 });
    h = watcherLine(h, { type: "ready" }, 6);
    expect(h).toEqual({ state: "connected", since: 6, lastLineAt: 6 });
    h = watcherExited(h, "Error: connection lost", 100);
    expect(h).toEqual({ state: "down", since: 100, lastLineAt: 6, lastError: "Error: connection lost" });
    h = watcherStarted(h, 200);
    expect(h.state).toBe("down");
    h = watcherExited(h, "Error: again", 300);
    expect(h).toEqual({ state: "down", since: 100, lastLineAt: 6, lastError: "Error: again" });
    h = watcherLine(h, { type: "ready" }, 400);
    expect(h).toEqual({ state: "connected", since: 400, lastLineAt: 400 });
  });

  test("the reason a watcher ended", () => {
    expect(exitReason("listening\nError: protocol mismatch\n\n", 1, null)).toBe("Error: protocol mismatch");
    expect(exitReason("", 1, null)).toBe("exited with code 1");
    expect(exitReason("", null, "SIGTERM")).toBe("stopped by SIGTERM");
  });

  test("the status bar names hosts whose watcher is down", () => {
    const up: WatcherHealth = { state: "connected", since: 0 };
    const down: WatcherHealth = { state: "down", since: 0, lastError: "x" };
    const connecting: WatcherHealth = { state: "connecting", since: 0 };
    expect(statusText([], [["server", up]])).toBeUndefined();
    expect(statusText(["done", "working", "done"], [["server", up], ["mac", connecting]])).toBe("workers: 2 done, 1 working");
    expect(statusText(["done"], [["server", down], ["mac", up], ["far", down]])).toBe("workers: 1 done · watcher down: server, far");
    expect(statusText([], new Map([["server", down]]))).toBe("workers: watcher down: server");
  });
});

describe("worker_list", () => {
  const workers = [
    { session: "sc/p", name: "theirs", state: "working", owner: UUID },
    { session: "sc/p", name: "mine", state: "blocked", kind: "question", owner: "ME" },
  ];
  test("this session's workers first, others marked with a short owner", () => {
    expect(listLines("server", "sc/", workers, "ME")).toEqual([
      "server:p/mine  blocked (question)",
      "server:p/theirs  working  [not this session's: owner …51546c8a]",
    ]);
    expect(countOwners(workers, "ME")).toEqual({ mine: 1, others: 1 });
    expect(countOwners(workers, "OTHER")).toEqual({ mine: 0, others: 2 });
  });
});

describe("worker_doctor", () => {
  test("shell commands quote what needs it", () => {
    expect(shellCommand(["rex", "-S", "allthings", "do", "/a b/workers.lua", "--args", `{"x":"it's"}`])).toBe(
      `rex -S allthings do '/a b/workers.lua' --args '{"x":"it'\\''s"}'`,
    );
  });

  test("ages", () => {
    expect(formatAge(4_400)).toBe("4 s");
    expect(formatAge(125_000)).toBe("2 min");
    expect(formatAge(7_300_000)).toBe("2 h");
  });

  test("known values, and unknown ones with the command to check them", () => {
    const now = 1_000_000;
    const hosts: DoctorHost[] = [
      {
        host: "server",
        rexHost: "allthings",
        reach: { ok: false, error: "Error: connecting to Rex server:\nno such host" },
        reachCheck: "rex -S allthings api call server.status",
        watcher: { state: "down", since: now - 90_000, lastLineAt: undefined, lastError: "Error: connecting" },
        watcherCheck: "rex -S allthings do --all watch.lua",
        workers: { ok: false, error: "connecting to Rex server" },
        workersCheck: "rex -S allthings do workers.lua",
      },
      {
        host: "mac",
        reach: { ok: true },
        reachCheck: "rex api call server.status",
        watcher: { state: "connected", since: now - 3_600_000, lastLineAt: now - 12_000 },
        watcherCheck: "rex do --all watch.lua",
        workers: { ok: true, mine: 2, others: 1 },
        workersCheck: "rex do workers.lua",
      },
      {
        host: "new",
        reach: { ok: true },
        reachCheck: "rex api call server.status",
        watcher: undefined,
        watcherCheck: "rex do --all watch.lua",
        workers: { ok: true, mine: 0, others: 0 },
        workersCheck: "rex do workers.lua",
      },
    ];
    expect(formatDoctor(hosts, 2, "sc/", now)).toBe(
      [
        "server (rex -S allthings)",
        "  rex: unreachable: Error: connecting to Rex server:",
        "      no such host",
        "    check: rex -S allthings api call server.status",
        "  watcher: down for 1 min, last line never, last error: Error: connecting",
        "    check: rex -S allthings do --all watch.lua",
        "  protocol: unknown (extension 2): connecting to Rex server",
        "    check: rex -S allthings do workers.lua",
        "  workers: unknown",
        "    check: rex -S allthings do workers.lua",
        "",
        "mac (this machine)",
        "  rex: reachable",
        "  watcher: connected for 1 h, last line 12 s ago",
        "  protocol: 2 (extension and Rex scripts agree)",
        "  workers: 2 this session's, 1 of other sessions in sc/",
        "",
        "new (this machine)",
        "  rex: reachable",
        "  watcher: unknown (not started)",
        "    check: rex do --all watch.lua",
        "  protocol: 2 (extension and Rex scripts agree)",
        "  workers: 0 this session's, 0 of other sessions in sc/",
      ].join("\n"),
    );
  });
});
