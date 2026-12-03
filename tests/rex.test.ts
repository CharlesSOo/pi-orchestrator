// The extension and the Lua scripts against the local Rex server. Workers run `sleep` or a command
// that fails, not Pi. Everything lives in one session labelled test/it-<random>, removed at the end.
// Skipped when no Rex server answers.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { type Exec, loadPi, orchestratorDir, until } from "./helpers.ts";

const WORKERS_LUA = join(import.meta.dir, "../shared/rex/workers.lua");
const WATCH_LUA = join(import.meta.dir, "../shared/rex/watch.lua");
const project = `it-${randomBytes(3).toString("hex")}`;
const session = `test/${project}`;
const dir = orchestratorDir([project]);
const root = join(dir, "root");
const id = (name: string) => `${project}/${name}`;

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
const spawnAs = (owner: string, name: string, command: string[], workDir = root) =>
  lua({ op: "spawn", session, name, owner, dir: workDir, command });

/** Run watch.lua for this test's session as `owner`, collecting its JSON lines. Null leaves the owner out. */
function watcher(owner: string | null) {
  const args = ["rex", "do", "--all", WATCH_LUA, `prefix=${session}`, ...(owner ? [`owner=${owner}`] : [])];
  const p = Bun.spawn(args, { stdout: "pipe", stderr: "pipe", env: { ...process.env, REX_SESSION: undefined, REX_BLOCK: undefined } });
  const lines: Record<string, any>[] = [];
  (async () => {
    let buffer = "";
    for await (const chunk of p.stdout) {
      buffer += new TextDecoder().decode(chunk);
      const parts = buffer.split("\n");
      buffer = parts.pop() ?? "";
      for (const l of parts) {
        try {
          lines.push(JSON.parse(l));
        } catch {}
      }
    }
  })();
  return { p, lines, names: () => lines.filter((l) => l.name).map((l) => `${l.type}:${l.name}`) };
}

const rexUp = (await exec("rex", ["api", "call", "server.status"])).code === 0;

describe.skipIf(!rexUp)("against Rex", () => {
  beforeAll(async () => {
    await spawnAs("A", "a1", ["sleep", "300"]);
    await spawnAs("A", "a2", ["sleep", "300"]);
    await spawnAs("B", "b1", ["sleep", "300"]);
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

  test("worker_result, worker_send and worker_close refuse another session's worker", async () => {
    const b = loadPi(dir, "B", exec);
    for (const [tool, params] of [
      ["worker_result", {}],
      ["worker_send", { message: "hi" }],
      ["worker_close", {}],
    ] as const) {
      await expect(b.call(tool, { worker: id("a1"), ...params })).rejects.toThrow("worker a1 belongs to another Pi session");
    }
    // Still there for its owner.
    expect(await loadPi(dir, "A", exec).call("worker_list")).toContain(id("a1"));
  }, 60_000);

  test("worker_close works for the owner", async () => {
    const a = loadPi(dir, "A", exec);
    expect(await a.call("worker_close", { worker: id("a2") })).toBe(`Closed ${id("a2")}.`);
    expect(await a.call("worker_list")).toBe(`${id("a1")}  none`);
  }, 30_000);

  test("spawn: a missing project folder, and a command that exits at once, fail with a clear error", async () => {
    const missing = join(root, "no-such-folder");
    await expect(spawnAs("A", "nodir", ["sleep", "1"], missing)).rejects.toThrow(`project folder ${missing} does not exist on this host`);
    await expect(spawnAs("A", "boom", ["sh", "-c", "echo starting; echo boom >&2; exit 1"])).rejects.toThrow(
      "worker exited at once (exit status 1):\nstarting\nboom",
    );
  }, 30_000);

  test("workers.lua and watch.lua refuse a missing owner", async () => {
    await expect(lua({ op: "list", prefix: session })).rejects.toThrow("Error: owner is required");
    const w = watcher(null);
    expect(await w.p.exited).not.toBe(0);
    expect(await new Response(w.p.stderr).text()).toContain("Error: owner is required");
    expect(w.lines).toEqual([]);
  }, 30_000);

  test("watch.lua reports only the given owner's workers", async () => {
    const a = watcher("A");
    const b = watcher("B");
    try {
      await until(() => a.lines.some((l) => l.type === "ready") && b.lines.some((l) => l.type === "ready"), 20_000);
      expect(a.names()).toContain("status:a1");
      expect(b.names()).toEqual(["status:b1"]);
      await spawnAs("A", "wa", ["sh", "-c", "sleep 3; exit 3"]);
      await spawnAs("B", "wb", ["sh", "-c", "sleep 3; exit 4"]);
      await until(() => a.names().includes("status:wa") && b.names().includes("status:wb"), 20_000);
      await lua({ op: "close", session, name: "wa", owner: "A" });
      await lua({ op: "close", session, name: "wb", owner: "B" });
      await until(() => a.names().includes("closed:wa") && b.names().includes("closed:wb"), 20_000);
      await Bun.sleep(500);
      expect(a.lines.filter((l) => l.name).every((l) => ["a1", "wa"].includes(l.name))).toBe(true);
      expect(b.lines.filter((l) => l.name).every((l) => ["b1", "wb"].includes(l.name))).toBe(true);
      expect(a.lines.find((l) => l.name === "wa" && l.state === "exited")?.msg).toBe("exit status 3");
    } finally {
      a.p.kill();
      b.p.kill();
    }
  }, 60_000);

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
