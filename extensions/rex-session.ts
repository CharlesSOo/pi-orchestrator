// rex-session: pi-subagents opens a `machine: "local"` child in a new tab of the Rex session named by REX_SESSION.
// Rex gives a pane REX_BLOCK but not REX_SESSION, so set it here to the shared session labelled "Agent sessions"
// (created when missing), so every orchestrator's workers land in one place instead of in the orchestrator's own
// session. A REX_SESSION already in the environment is kept, unless it is just this pane's own session (what an
// older version of this extension set, so a /reload still moves new workers to "Agent sessions"). `rex window rename` without a window still renames the
// pane's own tab (it follows REX_BLOCK), so the orchestrator naming its tab is unaffected.
//
// When Pi starts in an orchestrator folder (one with an orchestrator.json) it also adds the Rex sessions
// "Orchestrator Workspace" and "Agent sessions" if they are missing, "Agent sessions" collapsed. It never renames,
// moves or collapses a session that already exists, so the sidebar stays as the user arranged it. /rex-sidebar does
// the same on demand.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const AGENTS_SESSION_LABEL = "Agent sessions";
export const ORCHESTRATOR_SESSION_LABEL = "Orchestrator Workspace";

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

/**
 * Rex sidebar setup: create the "Orchestrator Workspace" and "Agent sessions" sessions when they are missing, and
 * collapse "Agent sessions" in every connected Rex app when this call created it. Existing sessions are never renamed,
 * moved or collapsed. Returns the labels it created. Collapsing is best effort (an older Rex app skips it).
 */
export function setUpSidebar(rex: Rex): string[] {
  const labels = new Set(sessions(rex).map((s) => s.label));
  const created: string[] = [];
  for (const label of [ORCHESTRATOR_SESSION_LABEL, AGENTS_SESSION_LABEL]) {
    if (labels.has(label)) continue;
    rex(["new", label, "--window", "idle", "--json"]);
    created.push(label);
  }
  if (!created.includes(AGENTS_SESSION_LABEL)) return created;
  const agents = sessions(rex).find((s) => s.label === AGENTS_SESSION_LABEL)?.session_id;
  if (!agents) return created;
  let apps: string[] = [];
  try {
    const listed = JSON.parse(rex(["client", "ls", "--json"]));
    const clients: { client_id?: string; info?: { kind?: string } }[] = Array.isArray(listed) ? listed : listed.clients ?? [];
    apps = clients.filter((c) => c.info?.kind === "app" && typeof c.client_id === "string").map((c) => c.client_id!);
  } catch { /* no clients to collapse in */ }
  for (const app of apps) {
    try { rex(["-C", app, "do", "session.collapse", `session_id=${agents}`]); } catch { /* an older Rex app */ }
  }
  return created;
}

export default function (pi: ExtensionAPI) {
  const rex: Rex = (args) => execFileSync("rex", args, { encoding: "utf8", timeout: 5000 });
  pi.registerCommand("rex-sidebar", {
    description: 'Add the "Orchestrator Workspace" and "Agent sessions" Rex sessions when they are missing',
    handler: async (_args, ctx) => {
      if (!process.env.REX_BLOCK) { ctx.ui.notify("Not running in a Rex pane.", "warning"); return; }
      try {
        const created = setUpSidebar(rex);
        ctx.ui.notify(created.length ? `Added ${created.join(" and ")}.` : "Both sessions are already there.", "info");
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
  if (existsSync(join(process.cwd(), "orchestrator.json"))) {
    try { setUpSidebar(rex); } catch { /* Rex unreachable: nothing to add */ }
  }
  const pointHere = !process.env.REX_SESSION || process.env.REX_SESSION === own;
  let agents: string | undefined;
  if (pointHere) {
    try { agents = agentsSession(rex); } catch { /* fall back to this pane's own session below */ }
  }
  if (pointHere) {
    const target = agents ?? own;
    if (target) process.env.REX_SESSION = target;
  }
}
