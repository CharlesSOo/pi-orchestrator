// The extension and the Lua scripts against the local Rex server. Workers run `sleep` or a command
// that fails, not Pi. Everything lives in one session labelled test/it-<random>, removed at the end.
// Skipped when no Rex server answers.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { PROTOCOL_VERSION, shortOwner } from "../shared/pi/extensions/protocol.ts";
import { type Exec, loadPi, orchestratorDir, until } from "./helpers.ts";

const WORKERS_LUA = join(import.meta.dir, "../shared/rex/workers.lua");
const WATCH_LUA = join(import.meta.dir, "../shared/rex/watch.lua");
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

/** Run a workers.lua op directly, as sent; resolves to stdout or rejects with Rex's error. */
async function rawLua(args: Record<string, unknown>) {
  const r = await exec("rex", ["--timeout", "30s", "do", WORKERS_LUA, "--args", JSON.stringify(args)]);
  if (r.code !== 0) throw new Error(r.stderr.trim());
  return r.stdout;
}
/** Run a workers.lua op with the current protocol version, as the extension does. */
const lua = (args: Record<string, unknown>) => rawLua({ protocol: PROTOCOL_VERSION, ...args });
const spawnAs = (owner: string, name: string, command: string[]) =>
  lua({ op: "spawn", session, name, owner, dir: root, command });

/** Run watch.lua for this test's session as `owner`, collecting its JSON lines. Null leaves an argument out. */
function watcher(owner: string | null, protocol: number | null = PROTOCOL_VERSION) {
  const args = [
    "rex", "do", "--all", WATCH_LUA, `prefix=${session}`,
    ...(owner ? [`owner=${owner}`] : []),
    ...(protocol !== null ? [`protocol=${protocol}`] : []),
  ];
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

/** The error both scripts give a Pi whose extension sent `sent` (or no) protocol version. */
const mismatch = (sent: string, script: string) =>
  `pi-rex-workers protocol mismatch: this Pi's extension sent version ${sent}, ${script} expects version ${PROTOCOL_VERSION}. ` +
  "The Pi is running outdated extension code: run /reload in that Pi.";

async function untilAsync(check: () => Promise<boolean>, ms: number) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await Bun.sleep(200);
  }
}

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

  test("workers.lua and watch.lua refuse a missing or different protocol version, and a missing owner", async () => {
    // A Pi from before protocol versions sends an owner and no version.
    await expect(rawLua({ op: "list", prefix: session, owner: "A" })).rejects.toThrow(mismatch("none", "workers.lua"));
    await expect(rawLua({ protocol: 1, op: "list", prefix: session, owner: "A" })).rejects.toThrow(mismatch("1", "workers.lua"));
    await expect(lua({ op: "list", prefix: session })).rejects.toThrow("Error: owner is required");
    for (const [w, error] of [
      [watcher("A", null), mismatch("none", "watch.lua")],
      [watcher("A", 3), mismatch("3", "watch.lua")],
      [watcher(null), "Error: owner is required"],
    ] as const) {
      expect(await w.p.exited).not.toBe(0);
      expect(await new Response(w.p.stderr).text()).toContain(error);
      expect(w.lines).toEqual([]);
    }
  }, 30_000);

  test("watch.lua reports only the given owner's workers", async () => {
    const a = watcher("A");
    const b = watcher("B");
    try {
      await until(() => a.lines.some((l) => l.type === "ready") && b.lines.some((l) => l.type === "ready"), 20_000);
      // Snapshot: a1 is A's, b1 is B's; u1 (no owner) is nobody's.
      expect(a.names()).toContain("status:a1");
      expect(b.names()).toEqual(["status:b1"]);
      await spawnAs("A", "wa", ["sh", "-c", "sleep 3; exit 3"]);
      await spawnAs("B", "wb", ["sh", "-c", "sleep 3; exit 4"]);
      await until(() => a.names().includes("status:wa") && b.names().includes("status:wb"), 20_000);
      await lua({ op: "close", session, name: "wa", owner: "A" });
      await lua({ op: "close", session, name: "wb", owner: "B" });
      await until(() => a.names().includes("closed:wa") && b.names().includes("closed:wb"), 20_000);
      await Bun.sleep(500);
      expect(a.lines.filter((l) => l.name).every((l) => ["a1", "a2", "wa"].includes(l.name))).toBe(true);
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

  test("an orphaned worker: listed with all, refused, adopted, then this session's in every tool and the watcher", async () => {
    const old = randomUUID(); // the session the worker was started in, before /new
    const me = randomUUID();
    await spawnAs(old, "orphan", ["sleep", "300"]);
    const c = loadPi(dir, me, exec);
    const oldWatch = watcher(old);
    const myWatch = watcher(me);
    c.start();
    try {
      await until(() => oldWatch.lines.some((l) => l.type === "ready") && myWatch.lines.some((l) => l.type === "ready"), 20_000);
      await untilAsync(async () => (await c.call("worker_doctor")).includes("watcher: connected"), 20_000);
      expect(await c.call("worker_list")).not.toContain("orphan");
      expect((await c.call("worker_list", { all: true })).split("\n")).toContain(
        `${id("orphan")}  none  [not this session's: owner ${shortOwner(old)}]`,
      );
      await expect(c.call("worker_send", { worker: id("orphan"), message: "hi" })).rejects.toThrow(
        "worker orphan belongs to another Pi session",
      );

      expect(await c.call("worker_adopt", { worker: id("orphan") })).toBe(
        `Adopted ${id("orphan")} from session ${shortOwner(old)}; it is now this session's worker.`,
      );
      expect(await c.call("worker_adopt", { worker: id("orphan") })).toBe(`${id("orphan")} is already this session's worker.`);
      expect(await c.call("worker_list")).toBe(`${id("orphan")}  none`);
      // The watchers see the relabel: the new owner's reports it, the old owner's lets it go.
      await until(() => myWatch.names().includes("status:orphan") && oldWatch.names().includes("disowned:orphan"), 20_000);
      await until(() => c.status() === "workers: 1 none", 20_000);
      await expect(lua({ op: "close", session, name: "orphan", owner: old })).rejects.toThrow(
        "worker orphan belongs to another Pi session",
      );
      expect(await c.call("worker_close", { worker: id("orphan") })).toBe(`Closed ${id("orphan")}.`);
      await until(() => c.status() === undefined, 20_000);
      expect(c.messages).toEqual([]);
    } finally {
      c.stop();
      oldWatch.p.kill();
      myWatch.p.kill();
    }
  }, 90_000);

  test("worker_adopt refuses a block without an owner", async () => {
    await expect(loadPi(dir, "C", exec).call("worker_adopt", { worker: id("u1") })).rejects.toThrow(
      "worker u1 has no owning Pi session",
    );
  }, 30_000);

  test("worker_doctor against this machine's Rex", async () => {
    const a = loadPi(dir, "A", exec);
    a.start();
    try {
      let report = "";
      await untilAsync(async () => (report = await a.call("worker_doctor")).includes("watcher: connected"), 20_000);
      expect(report).toMatch(
        new RegExp(
          "^local \\(this machine\\)\n  rex: reachable\n  watcher: connected for \\d+ s, last line \\d+ s ago\n" +
            `  protocol: ${PROTOCOL_VERSION} \\(extension and Rex scripts agree\\)\n` +
            "  workers: [1-9]\\d* this session's, [1-9]\\d* of other sessions in test/$",
        ),
      );
    } finally {
      a.stop();
    }
  }, 60_000);
});
