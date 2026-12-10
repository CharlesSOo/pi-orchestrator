// Pure logic behind the orchestrator extension: the folder's config and the rules text. No I/O here.

/** One place work can happen. */
export interface Place {
  /** Folder that holds the projects there. */
  root: string;
  /** ssh host for commands the orchestrator runs there itself. Not for this machine. */
  ssh?: string;
  /** Anything else that bears on choosing this place, in a sentence. */
  note?: string;
}

/**
 * `orchestrator.json` in an orchestrator folder: the places work can happen. A key is the name
 * the orchestrator passes as `machine` (a pi-subagents machine and Rex host label); `local` is
 * this machine.
 */
export interface Config {
  places: Record<string, Place>;
}

export const LOCAL = "local";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

export function parseConfig(json: string): Config {
  const raw: unknown = JSON.parse(json);
  if (!isObject(raw) || !isObject(raw.places) || Object.keys(raw.places).length === 0) {
    throw new Error(`orchestrator.json needs "places": at least one of { "<name>": { "root": "..." } }`);
  }
  const places: Record<string, Place> = {};
  for (const [name, value] of Object.entries(raw.places)) {
    if (!isObject(value) || !isText(value.root)) throw new Error(`orchestrator.json: place "${name}" is missing "root"`);
    for (const key of ["ssh", "note"] as const) {
      if (value[key] !== undefined && !isText(value[key])) throw new Error(`orchestrator.json: place "${name}" has an empty or non-text "${key}"`);
    }
    if (name === LOCAL && value.ssh !== undefined) throw new Error(`orchestrator.json: "local" is this machine and takes no "ssh"`);
    places[name] = { root: value.root, ...(value.ssh ? { ssh: value.ssh as string } : {}), ...(value.note ? { note: value.note as string } : {}) };
  }
  return { places };
}

const TODO_RULE =
  "- Keep the run on the todo list (`todo_write`): one item per piece of work, updated when an agent starts, finishes or fails. It is how I see what you are doing.\n";

const SUBSESSION_ROUTE =
  "- **A sub-session** (the `subsession` tool): a full Pi in its own Rex session, with everything a normal session has, which I can open and watch. For a piece of work big enough to deserve its own context. It costs a whole session, so it is not for anything a subagent or a few commands would settle.\n";

function placeLine(name: string, p: Place): string {
  const where = name === LOCAL ? "`local`, this machine" : `\`${name}\``;
  const ssh = p.ssh ? ` Quick commands there: \`ssh ${p.ssh}\`.` : "";
  const note = p.note ? ` ${p.note.replace(/\s*$/, "").replace(/([^.!?])$/, "$1.")}` : "";
  return `- ${where}: projects are folders under \`${p.root}\`.${ssh}${note}`;
}

/** The rules for one folder: `template` with its places, the package's own paths and the optional parts filled in. */
export function renderRules(template: string, config: Config, env: { packageDir: string; hasTodo: boolean; hasSubsession: boolean }): string {
  const values: Record<string, string> = {
    places: Object.entries(config.places)
      .map(([name, p]) => placeLine(name, p))
      .join("\n"),
    package: env.packageDir,
    todo: env.hasTodo ? TODO_RULE : "",
    subsession: env.hasSubsession ? SUBSESSION_ROUTE : "",
  };
  return template
    .replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) => {
      if (!(key in values)) throw new Error(`rules template has an unknown placeholder ${placeholder}`);
      return values[key];
    })
    .trim();
}
