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

/**
 * A fake ExtensionAPI and context for Pi session `sessionId`. `messages` holds what the extension
 * sent as user messages, `commands` what it ran through sendUserMessage with expandPromptTemplates.
 */
export function fakePi(sessionId: string, exec: Exec = async () => ({ code: 1, stdout: "", stderr: "no exec" })) {
  const tools = new Map<string, any>();
  const commands = new Map<string, any>();
  const handlers = new Map<string, ((event: unknown, ctx: unknown) => void)[]>();
  const messages: string[] = [];
  const dispatched: string[] = [];
  const notices: string[] = [];
  let status: string | undefined;
  let idle = true;
  const ctx = {
    sessionManager: { getSessionId: () => sessionId },
    isIdle: () => idle,
    ui: {
      setStatus: (_key: string, text: string | undefined) => (status = text),
      notify: (text: string) => notices.push(text),
    },
  };
  const pi = {
    registerTool: (t: { name: string }) => tools.set(t.name, t),
    registerCommand: (name: string, c: unknown) => commands.set(name, c),
    on: (event: string, h: (event: unknown, ctx: unknown) => void) => handlers.set(event, [...(handlers.get(event) ?? []), h]),
    exec: (cmd: string, args: string[]) => exec(cmd, args),
    sendUserMessage: (m: string, o?: { expandPromptTemplates?: boolean }) => (o?.expandPromptTemplates ? dispatched : messages).push(m),
  };
  const emit = (event: string, data: Record<string, unknown>) => {
    for (const h of handlers.get(event) ?? []) h({ type: event, ...data }, ctx);
  };
  return {
    api: pi as unknown as ExtensionAPI,
    tools,
    commands,
    messages,
    dispatched,
    notices,
    ctx,
    status: () => status,
    setIdle: (v: boolean) => (idle = v),
    emit,
    /** Call a tool; resolves to its text, rejects with its error. */
    call: async (name: string, params: Record<string, unknown> = {}) =>
      (await tools.get(name).execute("call", params, undefined, undefined, ctx)).content[0].text as string,
    start: (reason = "startup") => emit("session_start", { reason }),
    stop: (reason = "quit") => emit("session_shutdown", { reason }),
  };
}

/**
 * Load the extension in `dir` as Pi session `sessionId`. As in Pi, an instance serves one session:
 * /new, /resume and fork stop it and load a new one.
 */
export function loadPi(dir: string, sessionId: string, exec?: Exec) {
  const fake = fakePi(sessionId, exec);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    workers(fake.api);
  } finally {
    process.chdir(cwd);
  }
  return fake;
}

export async function until(check: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await Bun.sleep(50);
  }
}
