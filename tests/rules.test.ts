import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseConfig, renderRules } from "../src/rules.ts";

const template = readFileSync(new URL("../rules/orchestrator.md", import.meta.url), "utf8");
const config = { root: "/home/me/code", note: "Has the browser" };
const env = { packageDir: "/pkg", hasTodo: false };

test("parseConfig accepts a root and an optional note", () => {
  expect(parseConfig(JSON.stringify(config))).toEqual(config);
  expect(parseConfig(JSON.stringify({ root: "/r" }))).toEqual({ root: "/r" });
});

test("parseConfig names what is missing or malformed", () => {
  expect(() => parseConfig("{}")).toThrow('missing "root"');
  expect(() => parseConfig(JSON.stringify({ root: "/r", note: "" }))).toThrow('"note"');
  expect(() => parseConfig(JSON.stringify({ places: { local: { root: "/r" } } }))).toThrow('"places" is gone');
  expect(() => parseConfig("[]")).toThrow('"root"');
});

test("the shipped template renders with no placeholder left", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("{{");
  expect(text).toContain("Projects are folders under `/home/me/code`. Has the browser.");
  expect(text).toContain("/pkg/workflows/fan-out.js");
  expect(text).toContain("/pkg/bin/close-child-tabs");
  expect(text).toContain('subagent_dismiss({ ids: ["<run id>"] })');
  expect(text).toContain("**Stay answerable.**");
  expect(text).toContain('agent: "shell"');
});

test("building always goes to a worker with a brief file, in a Rex tab", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("none is required");
  expect(text).toContain("Do not make such a change yourself");
  expect(text).toContain("`subagent` is the only way work reaches a project");
  expect(text).toContain("`briefs/<short-name>.md`");
  expect(text).toContain('with `machine: "local"`');
  expect(text.match(/options: \{ machine: "local", context: "fresh" \}/g)).toHaveLength(2);
  expect(text).not.toContain("worktree: true");
  expect(text).toContain('in a new tab of the shared Rex session "Agent sessions"');
});

test("the orchestrator plans, waits, reviews and writes new information to the worker that has the job", () => {
  const text = renderRules(template, config, env);
  expect(text.startsWith("This folder is an orchestrator. You do not build.")).toBe(true);
  for (const part of ["- Plan:", "- Wait:", "- Review:", "- Pass on:"]) expect(text).toContain(part);
  expect(text).toContain('action: "steer"');
  expect(text).toContain('action: "resume"');
  expect(text.indexOf("**New information.**")).toBeLessThan(text.indexOf("**Stay answerable.**"));
});

test("a worker asks with contact_supervisor and the orchestrator answers or asks me", () => {
  const text = renderRules(template, config, env);
  expect(text).toContain("**Questions from a worker.**");
  expect(text).toContain('`contact_supervisor` (`reason: "need_decision"`) and waits');
  expect(text).toContain('subagent_supervisor({ action: "reply"');
  expect(text).toContain("do not end your run with a question");
  expect(text).toContain("**Reporting to me.**");
  expect(text.indexOf("**Questions from a worker.**")).toBeLessThan(text.indexOf("**Stay answerable.**"));
});

test("a model is passed only for the job it was named for", () => {
  const text = renderRules(template, config, env);
  expect(text).toContain("**Which model.** Leave `model` out of the call");
  expect(text).toContain("does not carry over to later jobs");
  expect(text).toContain("Your own model can change during a session; that is never a reason to pass it");
  expect(text).not.toMatch(/subagent\(\{[^}]*model:/);
});

test("there is one way to start an agent, and Rex sessions are left to the rex skill", () => {
  const text = renderRules(template, config, env);
  expect(text).not.toContain("subsession");
  expect(text).not.toContain("sub-session");
  expect(text).toContain("the `rex` skill (or `rex skill show`)");
  // It sits in the list of ways, before the next paragraph.
  expect(text.indexOf("**A Rex session I can open**")).toBeLessThan(text.indexOf("**Stay answerable.**"));
});

test("everything runs on this machine: no other place, ssh host or remote Rex session", () => {
  const text = renderRules(template, config, env);
  expect(text).toContain("**This machine.** All work happens here");
  expect(text).toContain("never with `-S` or on another host");
  for (const gone of ["{{places}}", "<place>", "ssh", "scp", "rex forward", "another machine uses", "subagents` session"]) {
    expect(text).not.toContain(gone);
  }
});

test("a worker has no time limit, in the rules and in fan-out", () => {
  const text = renderRules(template, config, env);
  expect(text).toContain("**No time limit.**");
  expect(text).toContain('action: "status"');
  const fanOut = readFileSync(new URL("../workflows/fan-out.js", import.meta.url), "utf8");
  expect(fanOut).toContain("timeoutMs: NO_DEADLINE");
  expect(fanOut).toContain("const NO_DEADLINE = 2147483647;");
});

test("live iteration asks for the cheapest check per tweak, and Checking defers to it", () => {
  const text = renderRules(template, config, env);
  expect(text).toContain("**Live iteration.**");
  expect(text).toContain("no browser check, screenshots, measurements, full test run or proof per tweak");
  expect(text).toContain("the tests run once, then");
  expect(text).toContain("more than about a minute without output");
  expect(text).toContain("/bin/worker-timing <run id>`");
  expect(text).toContain("**Checking.** This is for a finished job; while I iterate live, see Live iteration.");
});

test("the todo rule appears only when the todo tool is active", () => {
  expect(renderRules(template, config, env)).not.toContain("todo_write");
  expect(renderRules(template, config, { ...env, hasTodo: true })).toContain("- Keep the run on the todo list (`todo_write`)");
});

test("an unknown placeholder is an error, not silent text", () => {
  expect(() => renderRules("{{nope}}", config, env)).toThrow("{{nope}}");
});

test("longCommandSeconds is optional and must be a number of seconds", () => {
  expect(parseConfig(`{ "root": "/code", "longCommandSeconds": 0 }`)).toEqual({ root: "/code", longCommandSeconds: 0 });
  expect(() => parseConfig(`{ "root": "/code", "longCommandSeconds": "60" }`)).toThrow("longCommandSeconds");
});
