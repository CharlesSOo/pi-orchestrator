// rex-session: Rex gives a pane REX_BLOCK and REX_SERVER but not REX_SESSION. pi-subagents needs REX_SESSION
// for `machine: "local"` (a child Pi in a new tab of this Rex session), so set it to the session this pane is in.
import { execFileSync } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (_pi: ExtensionAPI) {
  if (!process.env.REX_BLOCK || process.env.REX_SESSION) return;
  try {
    const who = JSON.parse(execFileSync("rex", ["whoami", "--json"], { encoding: "utf8", timeout: 3000 }));
    if (typeof who.session_id === "string") process.env.REX_SESSION = who.session_id;
  } catch {
    // Not in Rex, or Rex is unreachable: `machine: "local"` then reports that itself.
  }
}
