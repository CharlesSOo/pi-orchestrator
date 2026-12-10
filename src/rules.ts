// Pure logic behind the orchestrator extension: the area config and the rules text. No I/O here.

/** `orchestrator.json` in an orchestrator folder: where that area's project work runs. */
export interface Config {
  /** pi-subagents machine label and Rex host label of the server, such as `allthings`. */
  machine: string;
  /** ssh host for commands the orchestrator runs itself on that server. */
  ssh: string;
  /** Folder that holds the projects on that server. */
  root: string;
  /** Project name to folder under `root`. When present, only these folders are projects. */
  projects?: Record<string, string>;
}

const isRecordOfStrings = (v: unknown): v is Record<string, string> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string" && x !== "");

export function parseConfig(json: string): Config {
  const raw: unknown = JSON.parse(json);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("orchestrator.json must be a JSON object");
  const { machine, ssh, root, projects } = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries({ machine, ssh, root })) {
    if (typeof value !== "string" || value === "") throw new Error(`orchestrator.json is missing "${key}"`);
  }
  if (projects !== undefined && (!isRecordOfStrings(projects) || Object.keys(projects).length === 0)) {
    throw new Error(`orchestrator.json "projects" must map project names to folder names`);
  }
  return { machine: machine as string, ssh: ssh as string, root: root as string, ...(projects ? { projects } : {}) };
}

const TODO_RULE =
  "- Keep the run on the todo list (`todo_write`): one item per piece of work, updated when a child starts, finishes or fails. It is how I see what you are doing.\n";

function projectsSentence(projects: Config["projects"]): string {
  if (!projects) return "Any folder directly under it is a project, named by its folder name.";
  const list = Object.entries(projects).map(([name, folder]) => (name === folder ? `\`${folder}\`` : `\`${folder}\` (${name})`));
  return `Work only in these project folders: ${list.join(", ")}.`;
}

/** The rules for one area: `template` with the area's values, the package's own paths and the optional rules filled in. */
export function renderRules(template: string, config: Config, env: { packageDir: string; hasTodo: boolean }): string {
  const values: Record<string, string> = {
    machine: config.machine,
    ssh: config.ssh,
    root: config.root,
    projects: projectsSentence(config.projects),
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
