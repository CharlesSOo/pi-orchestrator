import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseConfig, renderRules } from "../src/rules.ts";

const template = readFileSync(new URL("../rules/orchestrator.md", import.meta.url), "utf8");
const config = { machine: "box", ssh: "box-dev", root: "/srv/code" };
const env = { packageDir: "/pkg", hasTodo: false };

test("parseConfig accepts the required fields and an optional project list", () => {
  expect(parseConfig(JSON.stringify(config))).toEqual(config);
  const withProjects = { ...config, projects: { acme: "acme_email" } };
  expect(parseConfig(JSON.stringify(withProjects))).toEqual(withProjects);
});

test("parseConfig names what is missing or malformed", () => {
  expect(() => parseConfig(JSON.stringify({ machine: "box", ssh: "box-dev" }))).toThrow('missing "root"');
  expect(() => parseConfig(JSON.stringify({ ...config, projects: {} }))).toThrow('"projects"');
  expect(() => parseConfig(JSON.stringify({ ...config, projects: ["a"] }))).toThrow('"projects"');
  expect(() => parseConfig("[]")).toThrow("JSON object");
});

test("the shipped template renders with no placeholder left", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("{{");
  expect(text).toContain('machine: "box"');
  expect(text).toContain("ssh box-dev");
  expect(text).toContain("/pkg/workflows/fan-out.js");
  expect(text).toContain("/pkg/bin/close-child-tabs box-dev");
  expect(text).toContain("Any folder directly under it is a project");
  expect(text).toContain("**Stay answerable.**");
  expect(text).toContain('agent: "shell"');
});

test("a project list limits the folders", () => {
  const text = renderRules(template, { ...config, projects: { acme: "acme_email", site: "site" } }, env);
  expect(text).toContain("Work only in these project folders: `acme_email` (acme), `site`.");
  expect(text).not.toContain("Any folder directly under it");
});

test("the todo rule appears only when the todo tool is active", () => {
  expect(renderRules(template, config, env)).not.toContain("todo_write");
  expect(renderRules(template, config, { ...env, hasTodo: true })).toContain("- Keep the run on the todo list (`todo_write`)");
});

test("an unknown placeholder is an error, not silent text", () => {
  expect(() => renderRules("{{nope}}", config, env)).toThrow("{{nope}}");
});
