// What the extension and the Rex scripts (shared/rex/workers.lua, watch.lua) agree on. The Lua
// scripts hold their own copy of PROTOCOL_VERSION and of the label format; keep them in sync.

/**
 * Sent with every workers.lua op and to watch.lua. Each script holds the same number and refuses
 * any other, so a Pi still running older extension code gets one clear error. Bump it whenever an
 * op's arguments or replies, or the watcher's lines, change.
 */
export const PROTOCOL_VERSION = 2;

/** A worker's terminal block label: NAME@OWNER, OWNER being the ID of the Pi session that owns it. */
export const workerLabel = (name: string, owner: string) => `${name}@${owner}`;

/** A worker's ID, as tools take and show it: `server:myproject/fix-login-a1b2`. */
export const workerId = (hostKey: string, project: string, name: string) => `${hostKey}:${project}/${name}`;

export function parseWorkerId(id: string): { hostKey: string; project: string; name: string } {
  const m = /^([^:]+):([^/]+)\/(.+)$/.exec(id);
  if (!m) throw new Error(`"${id}" is not a worker ID (host:project/name)`);
  return { hostKey: m[1], project: m[2], name: m[3] };
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The worker Pi's session ID, `<area>-<project>-<name>`; worker_result finds its session file by it. */
export const workerPiSession = (area: string, project: string, name: string) => slug(`${area}-${project}-${name}`);

/**
 * A short form of an owner (Pi session) ID, for display. Pi session IDs are UUIDv7, whose leading
 * digits are a timestamp shared by sessions started close together, so the short form is the end.
 */
export const shortOwner = (owner: string) => (owner.length > 12 ? `…${owner.slice(-8)}` : owner);
