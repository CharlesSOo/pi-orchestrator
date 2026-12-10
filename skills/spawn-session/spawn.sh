#!/usr/bin/env bash
# Start a new Rex session running a fresh Pi seeded with a brief read from stdin.
# Usage: spawn.sh -n LABEL [-c DIR] [-S HOST] < brief.md
# -S HOST starts it on another machine (a label from `rex hosts`); DIR is then a folder on that machine.
# The new Pi is asked to write a report file when it finishes. The output names that file, where it
# will land on this machine, and the command that waits for the session and brings the report back.
set -euo pipefail

label="" dir="$PWD" host=""
while getopts "n:c:S:" opt; do
  case "$opt" in
    n) label="$OPTARG" ;;
    c) dir="$OPTARG" ;;
    S) host="$OPTARG" ;;
    *) echo "usage: spawn.sh -n LABEL [-c DIR] [-S HOST] < brief" >&2; exit 2 ;;
  esac
done
[ -n "$label" ] || { echo "spawn.sh: -n LABEL is required" >&2; exit 2; }
[ -n "$host" ] || [ -d "$dir" ] || { echo "spawn.sh: no such directory: $dir" >&2; exit 2; }

brief="$(cat)"
[ -n "${brief//[[:space:]]/}" ] || { echo "spawn.sh: empty brief on stdin" >&2; exit 2; }

# The session this was called from is local; everything after this line talks to the target host.
parent="$(rex session inspect --json 2>/dev/null | jq -r '.label // empty' || true)"
if [ -n "$host" ]; then rex() { command rex -S "$host" "$@"; }; fi

if rex ls --json | jq -e --arg l "$label" 'any(.sessions[]; .label == $l)' >/dev/null; then
  echo "spawn.sh: a Rex session labeled '$label' already exists" >&2; exit 1
fi

# The report: written by the new Pi under its home folder, copied back next to the calling Pi's session.
remote_report=".pi/reports/$label.md"
if [ -n "${PI_SESSION_FILE:-}" ]; then
  local_report="${PI_SESSION_FILE%.jsonl}/reports/$label.md"
else
  local_report="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/reports/$label.md"
fi
package="$(cd "$(dirname "$0")/../.." && pwd)"

brief+=$'\n\n---\n'"You were started from the Rex session \`${parent:-unknown}\` to handle this one subtask. "
brief+="Work only on it. The user reviews and steers this session directly. "
brief+="When you finish, or when you cannot continue, write a short report to \`~/$remote_report\` (create the folder): "
brief+="the outcome first, then what changed, what you checked, and what is still open."

created="$(rex new "$label" -c "$dir" --window "$label" --json -- pi -n "$label" -- "$brief")"
wait_cmd="$package/bin/wait-session${host:+ -S $host} -r $remote_report -o '$local_report' $label"
printf '%s\n' "$created" | jq -c --arg label "$label" --arg cwd "$dir" --arg host "${host:-local}" --arg report "$local_report" --arg wait "$wait_cmd" \
  '{session_id, label: $label, cwd: $cwd, host: $host, report: $report, wait: $wait}'
