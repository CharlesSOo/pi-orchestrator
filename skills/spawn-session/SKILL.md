---
name: spawn-session
description: Hand a self-contained subtask to a fresh Pi in its own Rex session, on this machine or a server, that the user can watch and steer. Use when a side task surfaces mid-conversation that is independent of the current thread (a separate bug, a different repo, a long investigation, a follow-up the user wants worked in parallel), or when the user says "spin that off", "new session for this", or similar.
---

# Spawn a session for a subtask

Starts a new Rex session, on this machine or on a server, running a fresh interactive Pi with a
brief as its first message. The user drives that session directly. Nothing comes back to this
thread unless you ask to be told when it ends (step 5).

## When it makes sense

Spawn when all of these hold:

- The subtask stands on its own: it can be described in a brief, and finishing this thread does
  not depend on its result.
- It is big enough to deserve its own context: multi-step work, a long investigation, or a
  different repo/project.
- The user would want to see or steer it, rather than just receive a result.

Do not spawn when:

- You need the result to continue here. Do it yourself, or use a subagent if the user asked for
  delegation.
- It is a few minutes of work. Just do it.
- It would edit the same files or worktree this thread is editing. Two writers in one tree collide.

If unsure, propose the split in one line and let the user decide. When the user asks for it, or the
case is clear, spawn and say so.

## How

1. Write a self-contained brief. The new agent sees none of this conversation. Include: the goal,
   the done condition, relevant paths with line numbers, what is already known or ruled out,
   constraints and decisions the user made. Keep it short.
2. Pick a label: two to four lowercase words joined by hyphens, naming the subtask.
3. Run `spawn.sh` from this skill's directory, setting `-c` to the project directory the subtask
   lives in:

```sh
<this skill's directory>/spawn.sh -n fix-login-redirect -c ~/Code/app <<'EOF'
<brief>
EOF
```

`-S HOST` starts the session on another machine (a label from `rex hosts`); `-c` is then a folder
on that machine. Use it when the project lives there. The script refuses a label that already
exists. It prints the new `session_id`, and two things for step 5: `report` and `wait`.

4. Tell the user the session label in one line, and continue with the current thread.
5. Only when this thread should learn how the session ended: run the printed `wait` command in the
   background, `subagent({ agent: "shell", task: "<the wait command>", async: true })`, and end your
   turn. Never run it in the foreground: it lasts as long as the session works. When the session's
   Pi finishes or gets stuck you are woken with its state, and its report is at the `report` path,
   a file under this session's folder. Read it then.
