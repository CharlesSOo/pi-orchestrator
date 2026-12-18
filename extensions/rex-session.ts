// rex-session: pi-subagents opens a `machine: "local"` child in a new tab of the Rex session named by REX_SESSION.
// Rex gives a pane REX_BLOCK but not REX_SESSION, so set it here to the shared session labelled "Agent sessions"
// (created when missing), so every orchestrator's workers land in one place instead of in the orchestrator's own
// session. A REX_SESSION already in the environment is kept, unless it is just this pane's own session (what an
// older version of this extension set, so a /reload still moves new workers to "Agent sessions"). `rex window rename` without a window still renames the
// pane's own tab (it follows REX_BLOCK), so the orchestrator naming its tab is unaffected.
import { execFileSync } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const AGENTS_SESSION_LABEL = "Agent sessions";

type Rex = (args: string[]) => string;

/** The oldest session labelled `label` (Rex ids are time-ordered), creating one when there is none. */
export function agentsSession(rex: Rex, label = AGENTS_SESSION_LABEL): string | undefined {
  const find = () => {
    const listed = JSON.parse(rex(["ls", "--json"]));
    const sessions: { session_id?: string; label?: string }[] = Array.isArray(listed) ? listed : listed.sessions ?? [];
    return sessions.filter((s) => s.label === label && typeof s.session_id === "string").map((s) => s.session_id!).sort()[0];
  };
  const found = find();
  if (found) return found;
  rex(["new", label, "--window", "idle", "--json"]);
  return find();
}

export default function (_pi: ExtensionAPI) {
  if (!process.env.REX_BLOCK) return;
  const rex: Rex = (args) => execFileSync("rex", args, { encoding: "utf8", timeout: 5000 });
  if (process.env.REX_SESSION) {
    try {
      const own = JSON.parse(rex(["whoami", "--json"])).session_id;
      if (process.env.REX_SESSION !== own) return;
    } catch {
      return;
    }
  }
  try {
    const session = agentsSession(rex);
    if (session) { process.env.REX_SESSION = session; return; }
  } catch {
    // Fall through to this pane's own session.
  }
  try {
    const who = JSON.parse(rex(["whoami", "--json"]));
    if (typeof who.session_id === "string") process.env.REX_SESSION = who.session_id;
  } catch {
    // Not in Rex, or Rex is unreachable: `machine: "local"` then reports that itself.
  }
}
