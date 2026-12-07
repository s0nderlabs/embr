#!/usr/bin/env bash
# Undo ops/standby/takeover.sh: point the hostname back at the box (A 13.229.2.221) and stop the
# Mac's tunnel, api and reader, and hand the keeper back. With --test: delete the standby-test
# record instead of re-pointing.
#   ops/standby/handback.sh [--test]
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
SB="$HOME/.config/embr/standby"
HOST="$(cat "$SB/host" 2>/dev/null || echo api.embr.s0nderlabs.com)"
TEST=""; [[ "${1:-}" == "--test" || "$HOST" == standby-test.* ]] && TEST=1
if [[ -n "$TEST" ]]; then
  [[ "$HOST" == standby-test.* ]] || { echo "no test takeover is active (nothing to undo)"; exit 0; }
  bun "$REPO/ops/standby/dns.ts" delete "$HOST"
else
  curl -sf -m 8 https://13.229.2.221/health -k -H "Host: api.embr.s0nderlabs.com" >/dev/null \
    || echo "warning: the box api does not answer yet; pointing DNS back anyway" >&2
  bun "$REPO/ops/standby/dns.ts" to-box "$HOST"
fi
for p in tunnel api reader; do
  f="$SB/$p.pid"
  if [[ -f "$f" ]] && kill -0 "$(cat "$f")" 2>/dev/null; then kill "$(cat "$f")" && echo "stopped $p (pid $(cat "$f"))"; fi
  rm -f "$f"
done
rm -f "$SB/host"

# Keeper: only when a Mac keeper is actually running. It keeps running until the box answers, so
# there is never a moment with no keeper; then it is stopped (and waited for, so its last write to
# the address book lands), its book goes to the box, and embr-keeper is enabled and started again.
KP="$SB/keeper.pid"
if [[ -z "$TEST" && -f "$KP" ]] && kill -0 "$(cat "$KP")" 2>/dev/null; then
  BSSH=(env EMBR_HOST="${EMBR_HOST:-ubuntu@13.229.2.221}" EMBR_SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}" "$REPO/ops/standby/box-ssh.sh")
  if ! "${BSSH[@]}" true 2>/dev/null; then
    echo "warning: the box does not answer over ssh; the Mac keeper stays on. Run handback.sh again once it does." >&2
    exit 1
  fi
  pid="$(cat "$KP")"; kill "$pid"
  for i in $(seq 1 30); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  kill -0 "$pid" 2>/dev/null && { echo "Mac keeper (pid $pid) did not exit; not handing back" >&2; exit 1; }
  rm -f "$KP"; echo "stopped keeper (pid $pid)"
  BOOK="$SB/keeper/addresses.devnet.json"
  python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$BOOK" \
    && "${BSSH[@]}" "cat > /tmp/embr-addresses.json" <"$BOOK" \
    && "${BSSH[@]}" "sudo install -m 640 -o embr -g embr /tmp/embr-addresses.json /var/lib/embr/keeper/addresses.devnet.json && rm -f /tmp/embr-addresses.json && sudo systemctl enable --now embr-keeper" \
    && echo "box keeper enabled and started with the Mac keeper's address book" \
    || { echo "error: hand-back failed; start a keeper by hand (box: sudo systemctl enable --now embr-keeper)" >&2; exit 1; }
fi
