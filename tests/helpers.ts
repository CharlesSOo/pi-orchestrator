// A stand-in for Pi's ExtensionAPI: enough of it to load the workers extension, call its tools as
// a given session, and see what it sends to that session.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import workers from "../shared/pi/extensions/workers.ts";

export type Exec = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

/** A folder holding a workers.json for area "test" on this machine, with one project folder per name. */
export function orchestratorDir(projects: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "pi-rex-workers-"));
  for (const p of projects) mkdirSync(join(dir, "root", p), { recursive: true });
  const config = { area: "test", model: "none/none", hosts: { local: { root: join(dir, "root") } } };
  writeFileSync(join(dir, "workers.json"), JSON.stringify(config));
  return dir;
}

/** Load the extension in `dir` as Pi session `sessionId`. */
export function loadPi(dir: string, sessionId: string, exec: Exec) {
  const tools = new Map<string, any>();
  const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
  const messages: string[] = [];
  let status: string | undefined;
  let id = sessionId;
  const ctx = {
    sessionManager: { getSessionId: () => id },
    isIdle: () => true,
    ui: { setStatus: (_key: string, text: string | undefined) => (status = text) },
  };
  const pi = {
    registerTool: (t: { name: string }) => tools.set(t.name, t),
    on: (event: string, h: (event: unknown, ctx: unknown) => void) => handlers.set(event, h),
    exec: (cmd: string, args: string[]) => exec(cmd, args),
    sendUserMessage: (m: string) => messages.push(m),
  };
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    workers(pi as unknown as ExtensionAPI);
  } finally {
    process.chdir(cwd);
  }
  return {
    messages,
    status: () => status,
    /** Call a tool; resolves to its text, rejects with its error. */
    call: async (name: string, params: Record<string, unknown> = {}) =>
      (await tools.get(name).execute("call", params, undefined, undefined, ctx)).content[0].text as string,
    /** Become another Pi session (/new, /resume, fork) and fire session_start as Pi does. */
    start: (newId = id) => {
      id = newId;
      handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, ctx);
    },
    stop: () => handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, ctx),
  };
}

export async function until(check: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await Bun.sleep(50);
  }
}
