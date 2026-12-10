#!/usr/bin/env bash
# Start a new Rex session running a fresh Pi seeded with a brief read from stdin.
# Usage: spawn.sh -n LABEL [-c DIR] [-S HOST] < brief.md
# -S HOST starts it on another machine (a label from `rex hosts`); DIR is then a folder on that machine.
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

brief+=$'\n\n---\n'"You were started from the Rex session \`${parent:-unknown}\` to handle this one subtask. "
brief+="Work only on it. The user reviews and steers this session directly."

created="$(rex new "$label" -c "$dir" --window "$label" --json -- pi -n "$label" -- "$brief")"
printf '%s\n' "$created" | jq -c --arg label "$label" --arg cwd "$dir" --arg host "${host:-local}" '{session_id, label: $label, cwd: $cwd, host: $host}'
