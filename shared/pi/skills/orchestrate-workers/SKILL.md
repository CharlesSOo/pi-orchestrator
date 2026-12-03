---
name: orchestrate-workers
description: Run work through Pi workers with the worker_* tools. Use when asked to build, fix, change, test or deploy something in a project from an orchestrator session. Not for looking things up or answering questions; use this session's research skills and tools for those.
---

# Orchestrate workers

You plan and track. Workers do the work, each in its own Pi session in the project's folder.

**Local is knowledge, server is work.** This Mac holds what the user knows and decides: their
notes, mail, calendar, accounts, and this conversation. The server is where things get built and
run: code, tests, deploys, scraping, long jobs. You are the local side. A brief carries the
knowledge a server worker needs to it; the worker's result comes back here.

**Decide first: is this knowledge or work?**

- **Knowledge** is a question to answer or a thing to find: a policy, a number, who owns something,
  what a document says, what happened in a thread. Answer it yourself, in this session, with the
  research skills and tools loaded here. If the user names a skill or tool, use that one. Spawn a
  worker for knowledge only when this session has no tool that can reach it.
- **Work** changes something or runs something: code, builds, tests, deploys, long jobs. Work goes
  to workers, as below.

1. **Split the work** into tasks that can run on their own. One worker per task; tasks that
   touch the same files go to the same worker, one after the other.
2. **Brief each worker** with `worker_spawn`. The worker sees only the brief, so include the goal,
   the facts and file paths it needs, the constraints (what not to touch, what needs the user's
   OK), and what to report back. Work goes to the server. Use the Mac only for a
   task about knowledge that lives here (notes, mail, calendar, a logged-in browser, a Mac app).
3. **End your turn.** A "Worker update" message arrives when a worker finishes, fails, or is
   blocked on a question or permission. Don't poll with `worker_list` in a loop.
4. **Read the outcome** with `worker_result`. Check it against the brief. If it falls short, say
   what is missing with `worker_send`; the same worker keeps its context.
5. **A blocked worker** needs an answer. Answer it with `worker_send` if the brief or the user
   already settled the question; otherwise ask the user and pass their answer on. A permission or
   trust prompt can only be answered by the user in the worker's own tab: tell them which worker.
6. **Close** finished workers with `worker_close` once their result is read, then report to the
   user: what was done, what was verified, and what is still open.

Worker IDs look like `server:myproject/fix-login-a1b2`. Workers belong to the Pi session that
started them: `worker_list` and "Worker update" messages show only yours, and the other tools
refuse a worker of another session. Rex does the filtering, per session. Other orchestrators in
this folder have their own; leave them alone. After `/new` or `/resume` you see only workers that
session started.

Pi reloads itself when this package is updated, as soon as it is idle ("pi-rex-workers updated,
reloaded"). If a worker tool fails with "this Pi's pi-rex-workers extension is outdated, run
/reload in it", tell the user to type `/reload`; you can't run it yourself.

If a worker's Pi exits, the update or the `worker_spawn` error carries the last lines it printed.
Read them before retrying, then `worker_close` the dead worker.
