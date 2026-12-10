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
const env = { packageDir: "/pkg", hasTodo: false, hasSubsession: false };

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
  expect(text).toContain("You decide which; none is required.");
});

test("the sub-session way appears only when that tool is active", () => {
  expect(renderRules(template, config, env)).not.toContain("`subsession` tool");
  const withIt = renderRules(template, config, { ...env, hasSubsession: true });
  expect(withIt).toContain("- **A sub-session** (the `subsession` tool)");
  // It sits in the list of ways, before the next paragraph.
  expect(withIt.indexOf("**A sub-session**")).toBeLessThan(withIt.indexOf("**Stay answerable.**"));
});

test("the todo rule appears only when the todo tool is active", () => {
  expect(renderRules(template, config, env)).not.toContain("todo_write");
  expect(renderRules(template, config, { ...env, hasTodo: true })).toContain("- Keep the run on the todo list (`todo_write`)");
});

test("an unknown placeholder is an error, not silent text", () => {
  expect(() => renderRules("{{nope}}", config, env)).toThrow("{{nope}}");
});
