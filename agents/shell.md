---
name: shell
description: Runs a shell command in the background on this machine and wakes the session with its output and exit status. The task is the command, nothing else.
runner:
  type: external-cli
  command: bash
  args:
    - -c
    - |
      # pi-subagents writes "<System instructions> ... <Task>" and then the task to stdin. Run only
      # the task, and run nothing when the <Task> line is missing (the format changed).
      script=$(mktemp) || exit 70
      trap 'rm -f "$script"' EXIT
      awk 'seen && /^## Acceptance Contract$/ { exit } seen { print } /^<Task>$/ { seen = 1 }' > "$script"
      if [ ! -s "$script" ]; then
        echo "shell agent: no command found after a <Task> line on stdin" >&2
        exit 64
      fi
      bash "$script"
  promptDelivery: stdin
async: true
acceptance: { level: "none", reason: "the task is a command to run, not a change to accept" }
systemPromptMode: replace
inheritProjectContext: false
inheritSkills: false
---
