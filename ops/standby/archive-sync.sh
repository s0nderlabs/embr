#!/usr/bin/env bash
# Ship the Mac logger archive (~/.agate-index-logger/data) to the box and import it into the
# reader's store, so an hour the box missed (restart, outage) is filled from the Mac's own read.
# Only COMPLETED UTC hours of yesterday and today are shipped; the import skips any (cloud, hour)
# the box already read, and the formula keeps one reading per hour, so a double read is harmless.
# Raw page bodies go only to the private box (/var/lib/embr/archive, owner embr, 750); they are
# never published. Run hourly by launchd (ops/launchd/xyz.s0nderlabs.embr-archive-sync.plist).
#
#   ops/standby/archive-sync.sh                 # yesterday + today
#   ops/standby/archive-sync.sh 2026-12-05      # from that day to today
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

HOST="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
ARCHIVE="${EMBR_ARCHIVE_A:-$HOME/.agate-index-logger/data}"
export EMBR_HOST="$HOST" EMBR_SSH_KEY="$SSH_KEY"
SSH=("$(dirname "$0")/box-ssh.sh")  # ssh to $HOST; refreshes the security group once if the Mac IP rotated
BUN=/home/embr/.bun/bin/bun

# An hourly snapshot of the box keeper's address book (demo months it listed), so a Mac takeover
# (ops/standby/takeover.sh) starts its keeper from recent state even if the box is already gone.
# Its own directory: never the live book of a running Mac keeper (~/.config/embr/standby/keeper).
mkdir -p "$HOME/.config/embr/standby"; chmod 700 "$HOME/.config/embr/standby"
KC="$HOME/.config/embr/standby/keeper-sync"; mkdir -p "$KC"
if "${SSH[@]}" "sudo cat /var/lib/embr/keeper/addresses.devnet.json" >"$KC/addresses.devnet.json.tmp" 2>/dev/null \
  && python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$KC/addresses.devnet.json.tmp" 2>/dev/null; then
  mv "$KC/addresses.devnet.json.tmp" "$KC/addresses.devnet.json"
else
  rm -f "$KC/addresses.devnet.json.tmp"
fi

today="$(date -u +%F)"
from="${1:-$(date -u -v-1d +%F)}"
now_hour="$(date -u +%FT%H)"
ts() { date -u +%FT%TZ; }

list="$(mktemp)"; trap 'rm -f "$list"' EXIT
d="$from"
while [[ "$d" < "$today" || "$d" == "$today" ]]; do
  if [[ -d "$ARCHIVE/raw/$d" ]]; then
    for h in "$ARCHIVE/raw/$d"/[0-2][0-9]; do
      [[ -d "$h" ]] || continue
      hh="$(basename "$h")"
      [[ "$d"T"$hh" < "$now_hour" ]] && echo "raw/$d/$hh/***" >> "$list"
    done
  fi
  d="$(date -u -j -v+1d -f %F "$d" +%F)"
done
n="$(grep -c . "$list" || true)"
echo "$(ts) archive-sync: $n completed hour dirs from $from to $today"
[[ "$n" -gt 0 ]] || exit 0
{ echo "readings.jsonl"; sed 's#/\*\*\*$##' "$list" | awk -F/ '{print $1"/"$2; print $1"/"$2"/"$3}'; echo raw; } | sort -u > "$list.inc"
cat "$list" >> "$list.inc"
# preflight through box-ssh.sh so a rotated Mac IP is let in before rsync (which uses plain ssh)
"${SSH[@]}" true
rsync -az --rsync-path="sudo -u embr rsync" -e "ssh -i $SSH_KEY -o BatchMode=yes -o StrictHostKeyChecking=accept-new" \
  --include-from="$list.inc" --exclude='*' "$ARCHIVE/" "$HOST:/var/lib/embr/archive/"
rm -f "$list.inc"
"${SSH[@]}" "cd /opt/embr/apps/reader && sudo -u embr env EMBR_DATA_DIR=/var/lib/embr/readings EMBR_LIVE_STATE=/var/lib/embr/reader/live.json \
  EMBR_ARCHIVE_A=/var/lib/embr/archive EMBR_ARCHIVE_C=/var/lib/embr/archive-c-unused $BUN src/main.ts import-archive --from $from --to $today"
