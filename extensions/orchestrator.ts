// Makes a folder an orchestrator: adds the orchestrator rules to the system prompt of a Pi started
// there, and switches on sub-sessions for it.
// A folder is an orchestrator folder when it has an orchestrator.json (see README). Everywhere else
// this extension does nothing; the package's agents still load.
// The rules text is rules/orchestrator.md; the logic is in src/rules.ts. Sub-sessions are their own
// plugin, pi-rex-subsession, which this package depends on and starts here and nowhere else.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import subsession from "pi-rex-subsession/extensions/subsession.ts";
import { parseConfig, renderRules } from "../src/rules.ts";

const PACKAGE_DIR = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");

export default function (pi: ExtensionAPI) {
  const configPath = join(process.cwd(), "orchestrator.json");
  if (!existsSync(configPath)) return;
  const config = parseConfig(readFileSync(configPath, "utf8"));
  const template = readFileSync(join(PACKAGE_DIR, "rules", "orchestrator.md"), "utf8");

  subsession(pi);

  // Set on every run: Pi sends a section again only when its text changed, which here happens when
  // the todo or sub-session tool is switched on or off.
  pi.on("before_agent_start", (event) => {
    const active = (name: string) => event.systemPromptOptions.selectedTools?.includes(name) ?? false;
    event.systemPromptOptions.sections.orchestrator = renderRules(template, config, {
      packageDir: PACKAGE_DIR,
      hasTodo: active("todo_write"),
      hasSubsession: active("subsession"),
    });
  });
}
