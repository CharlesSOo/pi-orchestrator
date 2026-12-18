import { expect, test } from "bun:test";
import { agentsSession } from "../extensions/rex-session.ts";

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
