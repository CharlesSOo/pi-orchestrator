// rex-session: pi-subagents opens a `machine: "local"` child in a new tab of the Rex session named by REX_SESSION.
// Rex gives a pane REX_BLOCK but not REX_SESSION, so set it here to the shared session labelled "Agent sessions"
// (created when missing), so every orchestrator's workers land in one place instead of in the orchestrator's own
// session. A REX_SESSION already in the environment is kept, unless it is just this pane's own session (what an
// older version of this extension set, so a /reload still moves new workers to "Agent sessions"). `rex window rename` without a window still renames the
// pane's own tab (it follows REX_BLOCK), so the orchestrator naming its tab is unaffected.
//
// The first time Pi starts in an orchestrator folder (one with an orchestrator.json) on this machine, it also sets up
// the Rex sidebar: the orchestrator's own session is labelled "Orchestrator Workspace" and put first, "Agent sessions"
// goes right under it, and every connected Rex app shows "Agent sessions" collapsed. A marker file in Pi's agent
// folder records that, so later starts and /reload leave the sidebar as the user has arranged it. /rex-sidebar does
// the same setup again on demand.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const AGENTS_SESSION_LABEL = "Agent sessions";
export const ORCHESTRATOR_SESSION_LABEL = "Orchestrator Workspace";

/** Present once the sidebar has been set up on this machine. */
export const sidebarMarker = () => join(getAgentDir(), "pi-orchestrator", "rex-sidebar-set-up");

type Rex = (args: string[]) => string;
type Session = { session_id?: string; label?: string | null };

function sessions(rex: Rex): Session[] {
  const listed = JSON.parse(rex(["ls", "--json"]));
  return Array.isArray(listed) ? listed : listed.sessions ?? [];
}

/** The oldest session labelled `label` (Rex ids are time-ordered), creating one when there is none. */
export function agentsSession(rex: Rex, label = AGENTS_SESSION_LABEL): string | undefined {
  const find = () =>
    sessions(rex).filter((s) => s.label === label && typeof s.session_id === "string").map((s) => s.session_id!).sort()[0];
  const found = find();
  if (found) return found;
  rex(["new", label, "--window", "idle", "--json"]);
  return find();
}

/** Set up the sidebar unless `marker` says it already was, then write `marker`. Returns whether it ran. */
export function setUpSidebarOnce(rex: Rex, own: string, agents: string | undefined, marker = sidebarMarker()): boolean {
  if (existsSync(marker)) return false;
  setUpSidebar(rex, own, agents);
  try {
    mkdirSync(dirname(marker), { recursive: true });
    writeFileSync(marker, `${new Date().toISOString()}\n`);
  } catch { /* unwritable agent folder: it runs again next start */ }
  return true;
}

/**
 * Sidebar order and state: `own` (the orchestrator's session) labelled "Orchestrator Workspace" and first,
 * `agents` right under it, and `agents` collapsed in every connected Rex app. Each step is best effort.
 */
export function setUpSidebar(rex: Rex, own: string, agents: string | undefined) {
  const step = (args: string[]) => { try { rex(args); } catch { /* an older Rex or app: skip this step */ } };
  let list: Session[] = [];
  try { list = sessions(rex); } catch { /* order steps below still work without the list */ }
  const label = list.find((s) => s.session_id === own)?.label;
  if (label !== ORCHESTRATOR_SESSION_LABEL) step(["session", "rename", own, ORCHESTRATOR_SESSION_LABEL]);
  const ids = list.map((s) => s.session_id);
  if (ids[0] !== own) step(["session", "move", own, "--index", "1"]);
  if (!agents || agents === own) return;
  if (!(ids[0] === own && ids[1] === agents)) step(["session", "move", agents, "--after", own]);
  let apps: string[] = [];
  try {
    const listed = JSON.parse(rex(["client", "ls", "--json"]));
    const clients: { client_id?: string; info?: { kind?: string } }[] = Array.isArray(listed) ? listed : listed.clients ?? [];
    apps = clients.filter((c) => c.info?.kind === "app" && typeof c.client_id === "string").map((c) => c.client_id!);
  } catch { /* no clients to collapse in */ }
  for (const app of apps) step(["-C", app, "do", "session.collapse", `session_id=${agents}`]);
}

export default function (pi: ExtensionAPI) {
  const rex: Rex = (args) => execFileSync("rex", args, { encoding: "utf8", timeout: 5000 });
  pi.registerCommand("rex-sidebar", {
    description: 'Put this session first in the Rex sidebar as "Orchestrator Workspace", with "Agent sessions" collapsed under it',
    handler: async (_args, ctx) => {
      if (!process.env.REX_BLOCK) { ctx.ui.notify("Not running in a Rex pane.", "warning"); return; }
      try {
        const own = JSON.parse(rex(["whoami", "--json"])).session_id;
        setUpSidebar(rex, own, agentsSession(rex));
        ctx.ui.notify("Rex sidebar set up.", "info");
      } catch (error) {
        ctx.ui.notify(`Rex sidebar not set up: ${(error as Error).message}`, "error");
      }
    },
  });
  if (!process.env.REX_BLOCK) return;
  let own: string | undefined;
  try {
    const id = JSON.parse(rex(["whoami", "--json"])).session_id;
    if (typeof id === "string") own = id;
  } catch {
    // Not in Rex, or Rex is unreachable: `machine: "local"` then reports that itself.
  }
  const orchestrator = own !== undefined && existsSync(join(process.cwd(), "orchestrator.json")) && !existsSync(sidebarMarker());
  const pointHere = !process.env.REX_SESSION || process.env.REX_SESSION === own;
  let agents: string | undefined;
  if (pointHere || orchestrator) {
    try { agents = agentsSession(rex); } catch { /* fall back to this pane's own session below */ }
  }
  if (pointHere) {
    const target = agents ?? own;
    if (target) process.env.REX_SESSION = target;
  }
  if (orchestrator) setUpSidebarOnce(rex, own!, agents);
}
