// The extension and the Lua scripts against the local Rex server. Workers run `sleep` or a command
// that fails, not Pi. Everything lives in one session labelled test/it-<random>, removed at the end.
// Skipped when no Rex server answers.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { type Exec, loadPi, orchestratorDir, until } from "./helpers.ts";

const WORKERS_LUA = join(import.meta.dir, "../shared/rex/workers.lua");
const project = `it-${randomBytes(3).toString("hex")}`;
const session = `test/${project}`;
const dir = orchestratorDir([project]);
const root = join(dir, "root");
const id = (name: string) => `local:${project}/${name}`;

const exec: Exec = async (cmd, args) => {
  const env = { ...process.env, REX_SESSION: undefined, REX_BLOCK: undefined };
  const p = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "pipe", env });
  const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, stdout, stderr };
};

/** Run a workers.lua op directly; resolves to stdout or rejects with Rex's error. */
async function lua(args: Record<string, unknown>) {
  const r = await exec("rex", ["--timeout", "30s", "do", WORKERS_LUA, "--args", JSON.stringify(args)]);
  if (r.code !== 0) throw new Error(r.stderr.trim());
  return r.stdout;
}
const spawnAs = (owner: string, name: string, command: string[]) =>
  lua({ op: "spawn", session, name, owner, dir: root, command });

const rexUp = (await exec("rex", ["api", "call", "server.status"])).code === 0;

describe.skipIf(!rexUp)("against Rex", () => {
  beforeAll(async () => {
    await spawnAs("A", "a1", ["sleep", "300"]);
    await spawnAs("A", "a2", ["sleep", "300"]);
    await spawnAs("B", "b1", ["sleep", "300"]);
    // A worker from before owners existed: a plain label.
    const r = await exec("rex", ["run", "-s", session, "--label", "u1", "--focus=false", "--", "sleep", "300"]);
    if (r.code !== 0) throw new Error(r.stderr);
  }, 60_000);

  afterAll(async () => {
    await exec("rex", ["kill", session]);
  });

  test("worker_list shows only the caller's workers", async () => {
    const a = loadPi(dir, "A", exec);
    const b = loadPi(dir, "B", exec);
    const c = loadPi(dir, "C", exec);
    expect((await a.call("worker_list")).split("\n").sort()).toEqual([`${id("a1")}  none`, `${id("a2")}  none`]);
    expect(await b.call("worker_list")).toBe(`${id("b1")}  none`);
    expect(await c.call("worker_list")).toBe("No workers.");
  }, 30_000);

  test("worker_result, worker_send and worker_close refuse another session's or an unowned worker", async () => {
    const b = loadPi(dir, "B", exec);
    for (const [tool, params] of [
      ["worker_result", {}],
      ["worker_send", { message: "hi" }],
      ["worker_close", {}],
    ] as const) {
      await expect(b.call(tool, { worker: id("a1"), ...params })).rejects.toThrow("worker a1 belongs to another Pi session");
      await expect(b.call(tool, { worker: id("u1"), ...params })).rejects.toThrow("worker u1 has no owning Pi session");
    }
    // Still there for its owner.
    expect(await loadPi(dir, "A", exec).call("worker_list")).toContain(id("a1"));
  }, 60_000);

  test("worker_close works for the owner", async () => {
    const a = loadPi(dir, "A", exec);
    expect(await a.call("worker_close", { worker: id("a2") })).toBe(`Closed ${id("a2")}.`);
    expect(await a.call("worker_list")).toBe(`${id("a1")}  none`);
  }, 30_000);

  test("spawn: a command that exits at once fails with its last output lines", async () => {
    await expect(spawnAs("A", "boom", ["sh", "-c", "echo starting; echo boom >&2; exit 1"])).rejects.toThrow(
      "worker exited at once (exit status 1):\nstarting\nboom",
    );
  }, 30_000);

  test("watcher: an exit after spawn returned reaches only the owner, with its last output lines", async () => {
    const a = loadPi(dir, "A", exec);
    const b = loadPi(dir, "B", exec);
    a.start();
    b.start();
    try {
      // The watcher's opening snapshot (a1 for A, b1 for B) shows it is listening.
      await until(() => a.status() === "workers: 1 none" && b.status() === "workers: 1 none", 20_000);
      await spawnAs("A", "late", ["sh", "-c", "sleep 4; echo starting; echo late-boom >&2; exit 2"]);
      await until(() => a.messages.length > 0, 20_000);
      expect(a.messages[0]).toBe(`Worker update:\n${id("late")} exited: exit status 2\n    starting\n    late-boom`);
      await Bun.sleep(2000);
      expect(b.messages).toEqual([]);
      expect(a.status()).toBe("workers: 1 none, 1 exited");
    } finally {
      a.stop();
      b.stop();
    }
  }, 60_000);
});
