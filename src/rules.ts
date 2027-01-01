// Pure logic behind the orchestrator extension: the folder's config and the rules text. No I/O here.

/**
 * `orchestrator.json` in an orchestrator folder. All work happens on this machine: `root` is the
 * folder that holds its projects, `note` anything else that bears on the work, in a sentence.
 * `longCommandSeconds` is how long a worker's command may be silent before the orchestrator is told (default 180, 0 is off).
 */
export interface Config {
  root: string;
  note?: string;
  longCommandSeconds?: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

export function parseConfig(json: string): Config {
  const raw: unknown = JSON.parse(json);
  if (!isObject(raw)) throw new Error(`orchestrator.json needs { "root": "<folder that holds the projects>" }`);
  if ("places" in raw) throw new Error(`orchestrator.json: "places" is gone; everything runs on this machine, so give { "root", "note" } directly`);
  if (!isText(raw.root)) throw new Error(`orchestrator.json is missing "root"`);
  if (raw.note !== undefined && !isText(raw.note)) throw new Error(`orchestrator.json has an empty or non-text "note"`);
  const seconds = raw.longCommandSeconds;
  if (seconds !== undefined && !(typeof seconds === "number" && seconds >= 0)) throw new Error(`orchestrator.json: "longCommandSeconds" must be a number of seconds, 0 for off`);
  return { root: raw.root, ...(raw.note ? { note: raw.note as string } : {}), ...(seconds !== undefined ? { longCommandSeconds: seconds } : {}) };
}

const TODO_RULE =
  "- Keep the run on the todo list (`todo_write`): one item per piece of work, updated when an agent starts, finishes or fails. It is how I see what you are doing.\n";

function whereLine(c: Config): string {
  const note = c.note ? ` ${c.note.replace(/\s*$/, "").replace(/([^.!?])$/, "$1.")}` : "";
  return `Projects are folders under \`${c.root}\`.${note}`;
}

/** The rules for one folder: `template` with its project folder, the package's own paths and the optional parts filled in. */
export function renderRules(template: string, config: Config, env: { packageDir: string; hasTodo: boolean }): string {
  const values: Record<string, string> = {
    where: whereLine(config),
    package: env.packageDir,
    todo: env.hasTodo ? TODO_RULE : "",
  };
  return template
    .replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) => {
      if (!(key in values)) throw new Error(`rules template has an unknown placeholder ${placeholder}`);
      return values[key];
    })
    .trim();
}
