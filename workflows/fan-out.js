// fan-out: run independent tasks as separate children and report each one.
// Call: subagent({ workflow: "<absolute path of this file>", async: true,
//                  args: { tasks: [{ key, agent, task, cwd? }, ...], concurrency? },
//                  options: { machine, context: "fresh" } })
// The parent gets a row per task: key, ok, runId and the reply or error. One failed child does not
// fail the others.
// - At most `concurrency` children run at once (default 3: more parallel launches fail on the server).
// - A launch that fails on the ssh socket or the pi-subagents bridge is tried once more; those two
//   errors are transient.
// - A long reply is cut to its start and end, so it does not sit in the parent's context for the rest
//   of the session. The whole reply stays in the child's run: subagent({ action: "status", id: runId }).
// - A child has no time limit: a build can take hours. pi-subagents has no "off", so each child gets
//   the largest deadline it accepts (24.8 days) in place of its 30-minute default. A child that goes
//   quiet is reported to the parent by pi-subagents' own attention notice.
// Workflow scripts may not define async functions, so this uses promise chains.
const tasks = args.tasks;
if (!Array.isArray(tasks) || tasks.length === 0) throw new Error("fan-out needs args.tasks: [{ key, agent, task, cwd? }, ...]");
const concurrency = Math.max(1, Math.min(Number(args.concurrency) || 3, tasks.length));
const TRANSIENT = /SSH StreamLocal forwarding did not create its local socket|did not start the pi-subagents bridge/;
const HEAD = 4000;
const TAIL = 2000;
const NO_DEADLINE = 2147483647;

function message(error) {
  return String(error && error.message ? error.message : error);
}

function start(t, key) {
  return runs.run(key, { agent: t.agent, task: t.task, timeoutMs: NO_DEADLINE, ...(t.cwd ? { cwd: t.cwd } : {}) });
}

function launch(t) {
  return start(t, t.key).catch((error) => (TRANSIENT.test(message(error)) ? start(t, `${t.key}-retry`) : Promise.reject(error)));
}

function shorten(reply, runId) {
  if (reply.length <= HEAD + TAIL) return reply;
  return `${reply.slice(0, HEAD)}\n\n[... ${reply.length - HEAD - TAIL} characters cut; for the whole reply: subagent({ action: "status", id: "${runId}" }) ...]\n\n${reply.slice(-TAIL)}`;
}

function row(t, result) {
  const reply = String(result.output ?? "").trim();
  // A child that finished without a reply did not report, so it counts as failed.
  if (!reply) return { key: t.key, ok: false, runId: result.runId, reply: "(child finished without a reply)" };
  return { key: t.key, ok: result.ok !== false, runId: result.runId, reply: shorten(reply, result.runId) };
}

const rows = new Array(tasks.length);
let next = 0;
function lane() {
  if (next >= tasks.length) return Promise.resolve();
  const i = next++;
  return launch(tasks[i])
    .then(
      (result) => row(tasks[i], result),
      (error) => ({ key: tasks[i].key, ok: false, reply: message(error) }),
    )
    .then((r) => {
      rows[i] = r;
      return lane();
    });
}
await Promise.all(Array.from({ length: concurrency }, lane));
return { ok: rows.filter((r) => r.ok).length, failed: rows.filter((r) => !r.ok).length, rows };
