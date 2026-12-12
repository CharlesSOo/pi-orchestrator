import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseConfig, renderRules } from "../src/rules.ts";

const template = readFileSync(new URL("../rules/orchestrator.md", import.meta.url), "utf8");
const config = {
  places: {
    local: { root: "/Users/me/code", note: "Has the browser" },
    box: { root: "/srv/code", ssh: "box-dev" },
  },
};
const env = { packageDir: "/pkg", hasTodo: false };

test("parseConfig accepts places with a root, and optional ssh and note", () => {
  expect(parseConfig(JSON.stringify(config))).toEqual(config);
});

test("parseConfig names what is missing or malformed", () => {
  expect(() => parseConfig("{}")).toThrow('"places"');
  expect(() => parseConfig(JSON.stringify({ places: {} }))).toThrow('"places"');
  expect(() => parseConfig(JSON.stringify({ places: { box: { ssh: "x" } } }))).toThrow('place "box" is missing "root"');
  expect(() => parseConfig(JSON.stringify({ places: { box: { root: "/r", note: "" } } }))).toThrow('"note"');
  expect(() => parseConfig(JSON.stringify({ places: { local: { root: "/r", ssh: "me" } } }))).toThrow('takes no "ssh"');
  expect(() => parseConfig("[]")).toThrow('"places"');
});

test("the shipped template renders with no placeholder left", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("{{");
  expect(text).toContain("- `local`, this machine: projects are folders under `/Users/me/code`. Has the browser.");
  expect(text).toContain("- `box`: projects are folders under `/srv/code`. Quick commands there: `ssh box-dev`.");
  expect(text).toContain("/pkg/workflows/fan-out.js");
  expect(text).toContain("/pkg/bin/close-child-tabs");
  expect(text).toContain("**Stay answerable.**");
  expect(text).toContain('agent: "shell"');
});

test("building always goes to a worker with a brief file, in a Rex tab", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("none is required");
  expect(text).toContain("Do not make such a change yourself");
  expect(text).toContain("`subagent` is the only way work reaches a project");
  expect(text).toContain("`briefs/<short-name>.md`");
  expect(text).toContain("with `machine` set, on this machine too");
  expect(text.match(/options: \{ machine: "<place>", context: "fresh" \}/g)).toHaveLength(2);
  expect(text).not.toContain("worktree: true");
});

test("the orchestrator plans, waits, reviews and writes new information to the worker that has the job", () => {
  const text = renderRules(template, config, env);
  expect(text.startsWith("This folder is an orchestrator. You do not build.")).toBe(true);
  for (const part of ["- Plan:", "- Wait:", "- Review:", "- Pass on:"]) expect(text).toContain(part);
  expect(text).toContain('action: "steer"');
  expect(text).toContain('action: "resume"');
  expect(text.indexOf("**New information.**")).toBeLessThan(text.indexOf("**Stay answerable.**"));
});

test("there is one way to start an agent, and Rex sessions are left to the rex skill", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("subsession");
  expect(text).not.toContain("sub-session");
  expect(text).toContain("the `rex` skill (or `rex skill show`)");
  // It sits in the list of ways, before the next paragraph.
  expect(text.indexOf("**A Rex session I can open**")).toBeLessThan(text.indexOf("**Stay answerable.**"));
});

test("a worker has no time limit, in the rules and in fan-out", () => {
  const text = renderRules(template, config, env);
  expect(text).toContain("**No time limit.**");
  expect(text).toContain('action: "status"');
  const fanOut = readFileSync(new URL("../workflows/fan-out.js", import.meta.url), "utf8");
  expect(fanOut).toContain("timeoutMs: NO_DEADLINE");
  expect(fanOut).toContain("const NO_DEADLINE = 2147483647;");
});

test("the todo rule appears only when the todo tool is active", () => {
  expect(renderRules(template, config, env)).not.toContain("todo_write");
  expect(renderRules(template, config, { ...env, hasTodo: true })).toContain("- Keep the run on the todo list (`todo_write`)");
});

test("an unknown placeholder is an error, not silent text", () => {
  expect(() => renderRules("{{nope}}", config, env)).toThrow("{{nope}}");
});
