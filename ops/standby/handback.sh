#!/usr/bin/env bash
# Undo ops/standby/takeover.sh: point the hostname back at the box (A 13.229.2.221) and stop the
# Mac's tunnel, api and reader. With --test: delete the standby-test record instead of re-pointing.
#   ops/standby/handback.sh [--test]
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
SB="$HOME/.config/embr/standby"
HOST="$(cat "$SB/host" 2>/dev/null || echo api.embr.s0nderlabs.com)"
if [[ "${1:-}" == "--test" || "$HOST" == standby-test.* ]]; then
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
