#!/bin/sh
# PreToolUse hook: rewrite Bash commands to their rtk form. Without rtk installed, it does nothing.
command -v rtk >/dev/null 2>&1 || exit 0
input=$(cat)
# rtk 0.37.1 printed "Everything up-to-date" for a git push that pushed nothing, so git push runs as is.
# A false match (e.g. a commit message saying "push") only skips rtk for that one call.
printf '%s' "$input" | grep -qE '\bgit\b[^;&|]*\bpush\b' && exit 0
printf '%s' "$input" | rtk hook claude || true
