// Reload Pi when this package's files change (a git pull), so no Pi keeps running old extension
// code. A reload only runs when Pi is idle: at once, or when the agent settles. ctx.reload() exists
// only on a command's context, so the reload goes through a command (docs/extensions.md, "ctx.reload()").
import { type FSWatcher, watch } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const RELOAD_COMMAND = "pi-rex-workers-reload";
export const NOTICE = "pi-rex-workers updated, reloaded";
/** A git pull writes several files over a moment; reload once, after the last. */
const DEBOUNCE_MS = 2_000;
/** Shows the notice from the new instance once the reload is complete (see the command). */
const NOTIFY_SLOT = Symbol.for("pi-rex-workers.reloaded");
type Slot = { [NOTIFY_SLOT]?: () => void };

export function selfReload(pi: ExtensionAPI, dirs: string[], debounceMs = DEBOUNCE_MS) {
  const slot = globalThis as Slot;
  let ctx: ExtensionContext | undefined;
  let watchers: FSWatcher[] = [];
  let timer: NodeJS.Timeout | undefined;
  let wanted = false;

  pi.registerCommand(RELOAD_COMMAND, {
    description: "Reload Pi to pick up a pi-rex-workers update",
    handler: async (_args, c) => {
      await c.reload();
      // This frame and `c` belong to the old instance now. Pi's own "Reloaded ..." line is shown;
      // the new instance's notice replaces it.
      slot[NOTIFY_SLOT]?.();
    },
  });

  function request() {
    timer = undefined;
    wanted = true;
    if (ctx?.isIdle()) run();
  }

  function run() {
    wanted = false;
    pi.sendUserMessage(`/${RELOAD_COMMAND}`, { expandPromptTemplates: true });
  }

  pi.on("session_start", (_event, c) => {
    ctx = c;
    const notify = () => c.ui.notify(NOTICE, "info");
    slot[NOTIFY_SLOT] = notify;
    watchers = dirs.map((dir) =>
      watch(dir, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(request, debounceMs);
      }),
    );
  });

  pi.on("agent_settled", () => {
    if (wanted) run();
  });

  pi.on("session_shutdown", () => {
    for (const w of watchers) w.close();
    watchers = [];
    clearTimeout(timer);
    timer = undefined;
    wanted = false;
    ctx = undefined;
    delete slot[NOTIFY_SLOT];
  });
}
