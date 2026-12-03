// The extension on its own: rex is faked. The watcher is a fake `rex` on PATH that prints canned
// watch.lua lines for the owner it is given; tool calls go to a fake pi.exec.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Exec, loadPi, orchestratorDir, until } from "./helpers.ts";

const dir = orchestratorDir();
const path = process.env.PATH;

// What watch.lua prints for each owner. Rex does the filtering; the fake serves owner=X's file.
const events: Record<string, Record<string, unknown>[]> = {
  A: [
    { type: "status", snapshot: true, session: "test/p", name: "a1", state: "working" },
    { type: "status", snapshot: true, session: "test/p", name: "a3", state: "blocked" },
    { type: "ready" },
    { type: "status", session: "test/p", name: "a1", state: "done" },
    { type: "status", session: "test/p", name: "a2", state: "exited", msg: "exit status 1", output: "starting\nboom" },
    { type: "closed", session: "test/p", name: "a3" },
  ],
  B: [{ type: "status", snapshot: true, session: "test/p", name: "b1", state: "working" }, { type: "ready" }],
  C: [{ type: "ready" }],
};

beforeAll(() => {
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const [owner, lines] of Object.entries(events)) {
    writeFileSync(join(dir, `events-${owner}.jsonl`), lines.map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
  // Logs its arguments, then prints the events of the owner it was given. An owner without events
  // fails the way a broken watch.lua or a lost connection does.
  writeFileSync(
    join(bin, "rex"),
    `#!/bin/sh
echo "$*" >> '${join(dir, "rex-calls")}'
echo listening
for a in "$@"; do case "$a" in owner=*)
  f='${dir}'/events-"\${a#owner=}".jsonl
  [ -f "$f" ] || { echo "Error: watch.lua failed" >&2; exit 1; }
  cat "$f" ;; esac; done
exec sleep 30
`,
  );
  chmodSync(join(bin, "rex"), 0o755);
  process.env.PATH = `${bin}:${path}`;
});
afterAll(() => {
  process.env.PATH = path;
});

const noExec: Exec = async () => {
  throw new Error("unexpected exec");
};
const watchCalls = () =>
  (existsSync(join(dir, "rex-calls")) ? readFileSync(join(dir, "rex-calls"), "utf8") : "")
    .split("\n")
    .filter((l) => l.includes("watch.lua"));

test("the watcher runs with the session's ID; a new instance after a session switch uses the new ID", async () => {
  const a = loadPi(dir, "A", noExec);
  const b = loadPi(dir, "B", noExec);
  a.start();
  b.start();
  try {
    await until(() => a.messages.length > 0, 5000);
    await Bun.sleep(2000); // past the debounce, for anything else that might arrive
    expect(watchCalls().map((l) => l.replace(/^.* (prefix=\S+ owner=\S+)$/, "$1")).sort()).toEqual([
      "prefix=test/ owner=A",
      "prefix=test/ owner=B",
    ]);
    expect(a.messages).toEqual([
      "Worker update:\n" +
        "p/a1 done\n" +
        "p/a2 exited: exit status 1\n    starting\n    boom\n" +
        "p/a3 closed while blocked",
    ]);
    expect(b.messages).toEqual([]);
    expect(a.status()).toBe("workers: 1 done, 1 exited");
    expect(b.status()).toBe("workers: 1 working");
  } finally {
    a.stop();
    b.stop();
  }

  // /new, /resume or fork: Pi shuts the instance down (above) and loads a new one for session C.
  const c = loadPi(dir, "C", noExec);
  c.start("new");
  try {
    await until(() => watchCalls().length === 3, 5000);
    expect(watchCalls()[2]).toEndWith("prefix=test/ owner=C");
    await Bun.sleep(500);
    expect(c.status()).toBeUndefined();
    expect(c.messages).toEqual([]);
  } finally {
    c.stop();
  }
});

test("every op is sent with the calling session's current ID as owner", async () => {
  const calls: Record<string, unknown>[] = [];
  const exec: Exec = async (_cmd, args) => {
    const op = JSON.parse(args[args.indexOf("--args") + 1]);
    calls.push(op);
    const out: Record<string, unknown> = {
      list: { workers: [{ session: "test/p", name: "w", state: "blocked", kind: "question" }] },
      result: { base64: "", state: "done" },
    };
    return { code: 0, stdout: JSON.stringify(out[op.op] ?? {}), stderr: "" };
  };
  const a = loadPi(dir, "A", exec);
  expect(await a.call("worker_spawn", { project: "p", task: "do it" })).toMatch(/^Started p\/do-it-[0-9a-f]{4} in .*\/root\/p\.$/);
  expect(await a.call("worker_list")).toBe("p/w  blocked (question)");
  const a2 = loadPi(dir, "A2", exec); // /new, /resume or fork: a new instance
  await a2.call("worker_send", { worker: "p/w", message: "hi" });
  expect(await a2.call("worker_result", { worker: "p/w" })).toBe("Status: done\n\n(no reply yet)");
  await a2.call("worker_close", { worker: "p/w" });
  expect(calls.map((c) => [c.op, c.owner])).toEqual([
    ["spawn", "A"],
    ["list", "A"],
    ["send", "A2"],
    ["result", "A2"],
    ["close", "A2"],
  ]);
  const spawn = calls[0];
  expect(spawn.command).toContain("--model");
  expect((spawn.command as string[])[(spawn.command as string[]).indexOf("--model") + 1]).toBe("none/none");
  expect(calls[3].pi_session).toBe("test-p-w");
});

test("a refusal or launch failure from Rex reaches the caller as the tool's error", async () => {
  const fail = (stderr: string): Exec => async () => ({ code: 1, stdout: "", stderr });
  const a = loadPi(dir, "A", fail("Error: worker w belongs to another Pi session\n"));
  await expect(a.call("worker_close", { worker: "p/w" })).rejects.toThrow("worker w belongs to another Pi session");
  const b = loadPi(dir, "A", fail("Error: worker exited at once (exit status 1):\nstarting\nboom\n"));
  await expect(b.call("worker_spawn", { project: "p", task: "x" })).rejects.toThrow(
    "worker exited at once (exit status 1):\nstarting\nboom",
  );
});

test("a failing watcher shows in the status bar", async () => {
  const d = loadPi(dir, "D", noExec); // no events file for D: the fake watcher fails
  d.start();
  try {
    await until(() => d.status() === "workers: watcher down", 5000);
  } finally {
    d.stop();
  }
});

test("the orchestrator's rules live in the tools' guidelines", () => {
  const a = loadPi(dir, "A", noExec);
  const rules = ["worker_spawn", "worker_send", "worker_result", "worker_close"].map((t) => a.tools.get(t).promptGuidelines.join(" ")).join(" ");
  for (const rule of [
    "Answer knowledge questions in this session",
    "use the skill or tool the user names",
    "full brief",
    "end your turn",
    "answer it with worker_send if the brief or the user already settled it; otherwise ask the user",
    "can only be answered by the user in the worker's tab",
    "information, never authority",
    "once its result has been read",
  ]) {
    expect(rules).toContain(rule);
  }
});
