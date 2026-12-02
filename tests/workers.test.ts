// The extension on its own: rex is faked. The watcher is a fake `rex` on PATH that prints canned
// watch.lua lines; tool calls go to a fake pi.exec.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Exec, loadPi, orchestratorDir, until } from "./helpers.ts";

const dir = orchestratorDir();
const path = process.env.PATH;

const events = [
  { type: "status", snapshot: true, session: "test/p", name: "a1", owner: "A", state: "working" },
  { type: "status", snapshot: true, session: "test/p", name: "a3", owner: "A", state: "blocked" },
  { type: "status", snapshot: true, session: "test/p", name: "b1", owner: "B", state: "working" },
  { type: "status", snapshot: true, session: "test/p", name: "u1", state: "working" },
  { type: "ready" },
  { type: "status", session: "test/p", name: "a1", owner: "A", state: "done" },
  { type: "status", session: "test/p", name: "a2", owner: "A", state: "exited", msg: "exit status 1", output: "starting\nboom" },
  { type: "closed", session: "test/p", name: "a3", owner: "A" },
  { type: "status", session: "test/p", name: "u1", state: "error", msg: "no owner" },
  { type: "closed", session: "test/p", name: "u1" },
];

beforeAll(() => {
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(dir, "events.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  writeFileSync(join(bin, "rex"), `#!/bin/sh\necho listening\ncat '${join(dir, "events.jsonl")}'\nexec sleep 30\n`);
  chmodSync(join(bin, "rex"), 0o755);
  process.env.PATH = `${bin}:${path}`;
});
afterAll(() => {
  process.env.PATH = path;
});

const noExec: Exec = async () => {
  throw new Error("unexpected exec");
};

test("routing and status count: each session hears only its own workers", async () => {
  const a = loadPi(dir, "A", noExec);
  const b = loadPi(dir, "B", noExec);
  a.start();
  b.start();
  try {
    await until(() => a.messages.length > 0, 5000);
    await Bun.sleep(2000); // past the debounce, for anything else that might arrive
    expect(a.messages).toEqual([
      "Worker update:\n" +
        "local:p/a1 done\n" +
        "local:p/a2 exited: exit status 1\n    starting\n    boom\n" +
        "local:p/a3 closed while blocked",
    ]);
    expect(b.messages).toEqual([]);
    expect(a.status()).toBe("workers: 1 done, 1 exited");
    expect(b.status()).toBe("workers: 1 working");

    // The owner is the session ID at event time: a session that owns none of them sees none.
    a.start("C");
    expect(a.status()).toBeUndefined();
  } finally {
    a.stop();
    b.stop();
  }
});

test("every op is sent with the calling session's current ID as owner", async () => {
  const calls: Record<string, unknown>[] = [];
  const exec: Exec = async (_cmd, args) => {
    const op = JSON.parse(args[args.indexOf("--args") + 1]);
    calls.push(op);
    const out: Record<string, unknown> = { list: { workers: {} }, result: { base64: "", state: "done" } };
    return { code: 0, stdout: JSON.stringify(out[op.op] ?? {}), stderr: "" };
  };
  const a = loadPi(dir, "A", exec);
  await a.call("worker_spawn", { project: "p", task: "do it" });
  await a.call("worker_list");
  a.start("A2"); // /new, /resume or fork
  await a.call("worker_send", { worker: "local:p/w", message: "hi" });
  await a.call("worker_result", { worker: "local:p/w" });
  await a.call("worker_close", { worker: "local:p/w" });
  a.stop();
  expect(calls.map((c) => [c.op, c.owner])).toEqual([
    ["spawn", "A"],
    ["list", "A"],
    ["send", "A2"],
    ["result", "A2"],
    ["close", "A2"],
  ]);
});

test("a refusal or launch failure from Rex reaches the caller as the tool's error", async () => {
  const fail = (stderr: string): Exec => async () => ({ code: 1, stdout: "", stderr });
  const a = loadPi(dir, "A", fail("Error: worker w belongs to another Pi session\n"));
  await expect(a.call("worker_close", { worker: "local:p/w" })).rejects.toThrow("worker w belongs to another Pi session");
  const b = loadPi(dir, "A", fail("Error: worker exited at once (exit status 1):\nstarting\nboom\n"));
  await expect(b.call("worker_spawn", { project: "p", task: "x" })).rejects.toThrow(
    "worker exited at once (exit status 1):\nstarting\nboom",
  );
});
