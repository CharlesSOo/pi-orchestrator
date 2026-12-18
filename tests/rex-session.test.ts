import { expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentsSession, setUpSidebar, setUpSidebarOnce } from "../extensions/rex-session.ts";

const list = (sessions: { session_id: string; label: string }[]) => JSON.stringify({ sessions });

test("workers go to the existing \"Agent sessions\" session, the oldest when there are several", () => {
  const calls: string[][] = [];
  const rex = (args: string[]) => { calls.push(args); return list([
    { session_id: "session:02", label: "Agent sessions" },
    { session_id: "session:00", label: "Orchestrator" },
    { session_id: "session:01", label: "Agent sessions" },
  ]); };
  expect(agentsSession(rex)).toBe("session:01");
  expect(calls).toEqual([["ls", "--json"]]);
});

test("a missing \"Agent sessions\" session is created once", () => {
  let created = false;
  const calls: string[][] = [];
  const rex = (args: string[]) => {
    calls.push(args);
    if (args[0] === "new") { created = true; return "{}"; }
    return list(created ? [{ session_id: "session:09", label: "Agent sessions" }] : []);
  };
  expect(agentsSession(rex)).toBe("session:09");
  expect(calls.filter((c) => c[0] === "new")).toEqual([["new", "Agent sessions", "--window", "idle", "--json"]]);
});

const fake = (sessions: { session_id: string; label: string }[], clients: object[] = []) => {
  const calls: string[][] = [];
  const rex = (args: string[]) => {
    calls.push(args);
    if (args[0] === "ls") return list(sessions);
    if (args[0] === "client") return JSON.stringify({ clients });
    return "{}";
  };
  return { rex, calls };
};

test("the sidebar puts \"Orchestrator Workspace\" first, \"Agent sessions\" under it, collapsed in each app", () => {
  const { rex, calls } = fake(
    [
      { session_id: "session:00", label: "Notes" },
      { session_id: "session:01", label: "Agent sessions" },
      { session_id: "session:02", label: "Main" },
    ],
    [
      { client_id: "client:mac", info: { kind: "app" } },
      { client_id: "client:cli", info: { kind: "cli" } },
    ],
  );
  setUpSidebar(rex, "session:02", "session:01");
  expect(calls.filter((c) => c[0] !== "ls" && c[0] !== "client")).toEqual([
    ["session", "rename", "session:02", "Orchestrator Workspace"],
    ["session", "move", "session:02", "--index", "1"],
    ["session", "move", "session:01", "--after", "session:02"],
    ["-C", "client:mac", "do", "session.collapse", "session_id=session:01"],
  ]);
});

test("a sidebar already in order is only collapsed, and a failing step does not stop the rest", () => {
  const calls: string[][] = [];
  const rex = (args: string[]) => {
    calls.push(args);
    if (args[0] === "ls") return list([
      { session_id: "session:02", label: "Orchestrator Workspace" },
      { session_id: "session:01", label: "Agent sessions" },
    ]);
    if (args[0] === "client") return JSON.stringify({ clients: [
      { client_id: "client:old", info: { kind: "app" } },
      { client_id: "client:mac", info: { kind: "app" } },
    ] });
    if (args[1] === "client:old") throw new Error("unknown action");
    return "{}";
  };
  setUpSidebar(rex, "session:02", "session:01");
  expect(calls.filter((c) => c[0] === "session")).toEqual([]);
  expect(calls.filter((c) => c[0] === "-C").map((c) => c[1])).toEqual(["client:old", "client:mac"]);
});

test("the sidebar is set up once: the marker file stops a second run", () => {
  const marker = join(mkdtempSync(join(tmpdir(), "rex-sidebar-")), "nested", "done");
  const { rex, calls } = fake([{ session_id: "session:02", label: "Main" }]);
  expect(setUpSidebarOnce(rex, "session:02", "session:01", marker)).toBe(true);
  expect(existsSync(marker)).toBe(true);
  const before = calls.length;
  expect(setUpSidebarOnce(rex, "session:02", "session:01", marker)).toBe(false);
  expect(calls.length).toBe(before);
});
