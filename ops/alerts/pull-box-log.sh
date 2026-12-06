#!/usr/bin/env bash
# Copy new lines of the box checker's JSONL alert log (/var/lib/embr/alerts/alerts.jsonl) into the
# Mac's (~/.local/state/embr/alerts.jsonl, same file the Mac standby checker appends to), so one
# local file holds every alert from both checkers. Run every 5 min by launchd
# xyz.s0nderlabs.embr-alerts-pull (through ops/launchd/run.ts). Only whole lines are copied; the
# byte offset already copied lives next to the Mac log. A shrunk box file (rotated) restarts at 0.
#
#   ops/alerts/pull-box-log.sh
set -uo pipefail
HOST="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
BOX_LOG="${EMBR_BOX_ALERT_LOG:-/var/lib/embr/alerts/alerts.jsonl}"
LOG="${EMBR_ALERT_LOG:-$HOME/.local/state/embr/alerts.jsonl}"
OFF_FILE="$LOG.box-offset"
mkdir -p "$(dirname "$LOG")"
off="$(cat "$OFF_FILE" 2>/dev/null || echo 0)"; [[ "$off" =~ ^[0-9]+$ ]] || off=0

# one ssh: print the box file size on the first line, then the bytes after the offset (bounded by
# that size, so a line being appended right now is never half-copied past the size we report)
# box-ssh.sh refreshes the box security group once and retries if the Mac's public IP rotated
out="$("$(dirname "$0")/../standby/box-ssh.sh" \
  "f=$BOX_LOG; s=\$(sudo stat -c %s \"\$f\" 2>/dev/null || echo 0); o=$off; [ \"\$s\" -lt \"\$o\" ] && o=0; echo \"\$s \$o\"; [ \"\$s\" -gt \"\$o\" ] && sudo tail -c +\$((o + 1)) \"\$f\" | head -c \$((s - o)); true")" || {
  echo "$(date -u +%FT%TZ) pull-box-log: ssh failed" >&2; exit 1; }

read -r size from <<<"$(head -n1 <<<"$out")"
[[ "$size" =~ ^[0-9]+$ && "$from" =~ ^[0-9]+$ ]] || { echo "$(date -u +%FT%TZ) pull-box-log: bad header" >&2; exit 1; }
body="$(tail -n +2 <<<"$out")"
if [[ -z "$body" ]]; then echo "$from" >"$OFF_FILE"; exit 0; fi
# the checker writes each line with its newline in one small append, so a chunk cut at a stat'ed
# size is whole lines; anything that is not a {...} line is dropped anyway
whole="$(printf '%s\n' "$body" | sed -n '/^{.*}$/p')"
n=0
if [[ -n "$whole" ]]; then
  printf '%s\n' "$whole" >>"$LOG"
  n="$(printf '%s\n' "$whole" | wc -l | tr -d ' ')"
fi
echo "$size" >"$OFF_FILE"
echo "$(date -u +%FT%TZ) pull-box-log: copied $n line(s), box offset $size"
