import { expect, test } from "bun:test";
import { agentsSession, setUpSidebar } from "../extensions/rex-session.ts";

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

const fake = (initial: { session_id: string; label: string }[], clients: object[] = []) => {
  const sessions = [...initial];
  const calls: string[][] = [];
  const rex = (args: string[]) => {
    calls.push(args);
    if (args[0] === "ls") return list(sessions);
    if (args[0] === "client") return JSON.stringify({ clients });
    if (args[0] === "new") sessions.push({ session_id: `session:new${sessions.length}`, label: args[1] });
    return "{}";
  };
  return { rex, calls };
};
const changes = (calls: string[][]) => calls.filter((c) => c[0] !== "ls" && c[0] !== "client");

test("both sessions are added when missing, and the new \"Agent sessions\" is collapsed in each app", () => {
  const { rex, calls } = fake([{ session_id: "session:00", label: "Management" }], [
    { client_id: "client:mac", info: { kind: "app" } },
    { client_id: "client:cli", info: { kind: "cli" } },
  ]);
  expect(setUpSidebar(rex)).toEqual(["Orchestrator Workspace", "Agent sessions"]);
  expect(changes(calls)).toEqual([
    ["new", "Orchestrator Workspace", "--window", "idle", "--json"],
    ["new", "Agent sessions", "--window", "idle", "--json"],
    ["-C", "client:mac", "do", "session.collapse", "session_id=session:new2"],
  ]);
});

test("existing sessions are never renamed, moved or collapsed", () => {
  const { rex, calls } = fake([
    { session_id: "session:00", label: "Management" },
    { session_id: "session:01", label: "Orchestrator Workspace" },
    { session_id: "session:02", label: "Agent sessions" },
  ], [{ client_id: "client:mac", info: { kind: "app" } }]);
  expect(setUpSidebar(rex)).toEqual([]);
  expect(changes(calls)).toEqual([]);
});

test("only the missing one is added; an existing \"Agent sessions\" is left expanded", () => {
  const { rex, calls } = fake([{ session_id: "session:02", label: "Agent sessions" }], [{ client_id: "client:mac", info: { kind: "app" } }]);
  expect(setUpSidebar(rex)).toEqual(["Orchestrator Workspace"]);
  expect(changes(calls)).toEqual([["new", "Orchestrator Workspace", "--window", "idle", "--json"]]);
});
