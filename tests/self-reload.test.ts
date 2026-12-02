// Self-reload against real files in a temp folder, with a fake Pi and a short debounce.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NOTICE, RELOAD_COMMAND, selfReload } from "../shared/pi/extensions/self-reload.ts";
import { fakePi, loadPi, orchestratorDir } from "./helpers.ts";

const DEBOUNCE = 300;
const RELOAD = `/${RELOAD_COMMAND}`;

function setup() {
  const root = mkdtempSync(join(tmpdir(), "pi-rex-workers-reload-"));
  const dirs = ["extensions", "rex", "skills"].map((d) => join(root, d));
  for (const d of dirs) mkdirSync(d);
  mkdirSync(join(dirs[2], "orchestrate-workers"));
  const pi = fakePi("A");
  selfReload(pi.api, dirs, DEBOUNCE);
  pi.start();
  return { pi, dirs };
}

/** What a git pull does: several files, a moment apart, one of them nested. */
async function pull(dirs: string[]) {
  writeFileSync(join(dirs[0], "workers.ts"), String(Math.random()));
  await Bun.sleep(100);
  writeFileSync(join(dirs[1], "watch.lua"), String(Math.random()));
  await Bun.sleep(100);
  writeFileSync(join(dirs[2], "orchestrate-workers", "SKILL.md"), String(Math.random()));
}

test("idle: a change reloads exactly once, after the debounce", async () => {
  const { pi, dirs } = setup();
  try {
    await pull(dirs);
    await Bun.sleep(DEBOUNCE / 2);
    expect(pi.dispatched).toEqual([]);
    await Bun.sleep(DEBOUNCE * 2);
    expect(pi.dispatched).toEqual([RELOAD]);
    expect(pi.messages).toEqual([]);
  } finally {
    pi.stop();
  }
});

test("busy: the reload waits for the agent to settle, then runs once", async () => {
  const { pi, dirs } = setup();
  try {
    pi.setIdle(false);
    await pull(dirs);
    await Bun.sleep(DEBOUNCE * 2);
    expect(pi.dispatched).toEqual([]);
    pi.setIdle(true);
    pi.emit("agent_settled", {});
    pi.emit("agent_settled", {});
    expect(pi.dispatched).toEqual([RELOAD]);
  } finally {
    pi.stop();
  }
});

test("after session_shutdown: no reload, pending or new", async () => {
  const { pi, dirs } = setup();
  pi.setIdle(false);
  await pull(dirs);
  await Bun.sleep(DEBOUNCE * 2); // a reload is now wanted
  pi.stop("reload");
  pi.emit("agent_settled", {});
  pi.setIdle(true);
  await pull(dirs);
  await Bun.sleep(DEBOUNCE * 2);
  expect(pi.dispatched).toEqual([]);
});

test("the command reloads, and the new instance shows the notice", async () => {
  const { pi: old, dirs } = setup();
  const fresh = fakePi("A");
  selfReload(fresh.api, dirs, DEBOUNCE);
  try {
    // ctx.reload(): Pi shuts the old instance down and starts the new one.
    const reload = async () => {
      old.stop("reload");
      fresh.start("reload");
    };
    await old.commands.get(RELOAD_COMMAND).handler("", { ...old.ctx, reload });
    expect(fresh.notices).toEqual([NOTICE]);
    expect(old.notices).toEqual([]);
  } finally {
    fresh.stop();
  }
});

test("the workers extension registers the reload command", () => {
  const pi = loadPi(orchestratorDir(), "A");
  expect([...pi.commands.keys()]).toEqual([RELOAD_COMMAND]);
});
