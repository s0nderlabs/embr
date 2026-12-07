#!/usr/bin/env bash
# Mac takeover when the box (13.229.2.221) is dead: run the reader and the live API on this Mac,
# expose the API through the named Cloudflare tunnel "embr-standby", and point
# api.embr.s0nderlabs.com at the tunnel. Undo with ops/standby/handback.sh. Full runbook:
# ops/standby/README.md. Run it from a terminal (the reader and api read ~/Documents).
#
#   ops/standby/takeover.sh            full takeover (reader daemon + api + tunnel + DNS swap)
#   ops/standby/takeover.sh --test     rehearsal on standby-test.embr.s0nderlabs.com: api + tunnel +
#                                      DNS on the test name, one reader pass, no reader daemon
# State, logs and pid files: ~/.config/embr/standby (mode 700). Secrets come from the Keychain
# (Helius key, files PUT token) and ~/.config/embr/keys (poster-standby, faucet-op); none is printed.
set -euo pipefail
export PATH="$HOME/.cre/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
TEST=""; [[ "${1:-}" == "--test" ]] && TEST=1
HOST="${EMBR_STANDBY_HOST:-$([[ -n "$TEST" ]] && echo standby-test.embr.s0nderlabs.com || echo api.embr.s0nderlabs.com)}"
PORT="${EMBR_STANDBY_PORT:-8797}"
TUNNEL_ID="${EMBR_TUNNEL_ID:-da6213f8-f253-487d-affb-58967e55aaac}"
BOX="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
SB="$HOME/.config/embr/standby"
mkdir -p "$SB/readings" "$SB/reader" "$SB/api" "$SB/logs"; chmod 700 "$SB"
say() { echo "$(date -u +%FT%TZ) [takeover${TEST:+ test}] $*"; }
[[ -f "$HOME/.cloudflared/$TUNNEL_ID.json" ]] || { echo "tunnel credentials ~/.cloudflared/$TUNNEL_ID.json missing (cloudflared tunnel create embr-standby)" >&2; exit 1; }

# 1. readings: copy the box's store if it still answers, else rebuild from the Mac logger archive
if ssh -i "$SSH_KEY" -o ConnectTimeout=8 -o BatchMode=yes "$BOX" true 2>/dev/null; then
  say "box reachable: copying /var/lib/embr/readings"
  rsync -a --rsync-path="sudo rsync" -e "ssh -i $SSH_KEY -o BatchMode=yes" "$BOX:/var/lib/embr/readings/" "$SB/readings/"
else
  say "box unreachable: importing the last 8 days from the Mac logger archive"
  (cd "$REPO/apps/reader" && EMBR_DATA_DIR="$SB/readings" bun src/main.ts import-archive --from "$(date -u -v-8d +%F)" --to "$(date -u +%F)")
fi

# 2. reader
RENV=(EMBR_DATA_DIR="$SB/readings" EMBR_LIVE_STATE="$SB/reader/live.json" EMBR_FIRST_DAY=2026-12-06
      EMBR_ADDRESSES="$REPO/ops/addresses.devnet.json" EMBR_POSTER_KEY="$HOME/.config/embr/keys/poster-standby.json")
if [[ -n "$TEST" ]]; then
  say "reader: one hourly pass (test)"
  (cd "$REPO/apps/reader" && env "${RENV[@]}" bun src/main.ts hour | tail -1)
else
  if [[ -f "$SB/reader.pid" ]] && kill -0 "$(cat "$SB/reader.pid")" 2>/dev/null; then say "reader already running"; else
    cd "$REPO/apps/reader"
    nohup env "${RENV[@]}" bun src/main.ts run >>"$SB/logs/reader.log" 2>&1 </dev/null &
    echo $! >"$SB/reader.pid"; cd "$REPO"
    say "reader daemon pid $(cat "$SB/reader.pid") (log $SB/logs/reader.log)"
  fi
fi

# 3. live API on 127.0.0.1:$PORT (same settings as /etc/embr/embr-api.env, local paths)
if [[ -f "$SB/api.pid" ]] && kill -0 "$(cat "$SB/api.pid")" 2>/dev/null; then say "api already running"; else
  cd "$REPO/apps/api"
  nohup env PORT="$PORT" EMBR_STATE_DIR="$SB/api" EMBR_READER_STATE="$SB/reader/live.json" \
    EMBR_FAUCET_KEY_PATH="$HOME/.config/embr/keys/faucet-op.json" EMBR_EVIDENCE_BASE=https://files.embr.s0nderlabs.com \
    EMBR_WEB_BASE=https://embr.s0nderlabs.com EMBR_MCP_URL=https://api.embr.s0nderlabs.com/mcp \
    EMBR_PUBLIC_RPC_HTTP=https://api.devnet.solana.com EMBR_PUBLIC_RPC_WS=wss://api.devnet.solana.com \
    EMBR_SEED_DIR="$REPO/packages/sources/seed" EMBR_FAUCET_PER_IP_PER_HOUR=5 EMBR_FAUCET_GLOBAL_PER_HOUR=30 \
    EMBR_OUR_ADDRESSES=Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6,FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP,G5FTSGGzjiFeTRd7rSZ4paWs6B94Kx3J5p5dyMuVtLvZ,F3htFnFLvCNtZo2L6Xdg9uSQ79MmUVSNd7YrxvAjTQZi \
    bun run src/server-live.ts >>"$SB/logs/api.log" 2>&1 </dev/null &
  echo $! >"$SB/api.pid"; cd "$REPO"
  say "api pid $(cat "$SB/api.pid") on 127.0.0.1:$PORT (log $SB/logs/api.log)"
fi
for i in $(seq 1 30); do curl -sf -m 3 "http://127.0.0.1:$PORT/health" >/dev/null && break; sleep 2; done
curl -sf -m 3 "http://127.0.0.1:$PORT/health" >/dev/null || { echo "local api did not come up, see $SB/logs/api.log" >&2; exit 1; }

say "local api healthy"

# 4. tunnel
cat >"$SB/cloudflared.yml" <<YML
tunnel: $TUNNEL_ID
credentials-file: $HOME/.cloudflared/$TUNNEL_ID.json
ingress:
  - hostname: $HOST
    service: http://127.0.0.1:$PORT
    originRequest:
      disableChunkedEncoding: false
  - service: http_status:404
YML
if [[ -f "$SB/tunnel.pid" ]] && kill -0 "$(cat "$SB/tunnel.pid")" 2>/dev/null; then kill "$(cat "$SB/tunnel.pid")"; sleep 2; fi
touch "$SB/logs/tunnel.log"; TL0=$(wc -l <"$SB/logs/tunnel.log")
nohup cloudflared tunnel --no-autoupdate --config "$SB/cloudflared.yml" run >>"$SB/logs/tunnel.log" 2>&1 </dev/null &
echo $! >"$SB/tunnel.pid"
for i in $(seq 1 30); do tail -n +$((TL0 + 1)) "$SB/logs/tunnel.log" 2>/dev/null | grep -q "Registered tunnel connection" && break; sleep 1; done
tail -n +$((TL0 + 1)) "$SB/logs/tunnel.log" | grep -q "Registered tunnel connection" || { echo "tunnel did not register, see $SB/logs/tunnel.log" >&2; exit 1; }
say "tunnel up (pid $(cat "$SB/tunnel.pid"))"

# 5. DNS
bun "$REPO/ops/standby/dns.ts" to-tunnel "$HOST"
echo "$HOST" >"$SB/host"

# 5b. keeper (quotes, daily pay, rules, demo clock). It runs on the box (embr-keeper) since Dec 7
# and two keepers must never run at once. Runs after the API failover, so a keeper problem never
# blocks the site. A box that still answers (box-ssh.sh refreshes the security group if the Mac IP
# rotated) gets its keeper stopped AND disabled, so a reboot cannot bring a second one back.
# Address book, only on a first start (a running Mac keeper's live book is never touched): the
# box's live copy, else the hourly snapshot archive-sync.sh keeps, else the keeper's committed seed.
if [[ -z "$TEST" ]]; then
  KS="$SB/keeper"; mkdir -p "$KS"
  BSSH=(env EMBR_HOST="$BOX" EMBR_SSH_KEY="$SSH_KEY" "$REPO/ops/standby/box-ssh.sh")
  if [[ -f "$SB/keeper.pid" ]] && kill -0 "$(cat "$SB/keeper.pid")" 2>/dev/null; then say "keeper already running"; else
    if "${BSSH[@]}" "sudo systemctl disable --now embr-keeper" 2>/dev/null; then
      say "box keeper stopped and disabled"
      "${BSSH[@]}" "sudo cat /var/lib/embr/keeper/addresses.devnet.json" >"$KS/book.tmp" 2>/dev/null || true
    else
      say "WARNING: box unreachable, its keeper could not be disabled; if the box comes back, run handback.sh (or sudo systemctl disable --now embr-keeper there) before anything else"
    fi
    if python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$KS/book.tmp" 2>/dev/null; then
      mv "$KS/book.tmp" "$KS/addresses.devnet.json"
    elif [[ -f "$SB/keeper-sync/addresses.devnet.json" ]]; then
      cp "$SB/keeper-sync/addresses.devnet.json" "$KS/addresses.devnet.json"; say "keeper book from the hourly snapshot"
    else
      say "no keeper book copy: the keeper starts from the committed seed"
    fi
    rm -f "$KS/book.tmp"
    cd "$REPO/apps/keeper"
    nohup env EMBR_STATE_DIR="$KS" bun src/main.ts >>"$SB/logs/keeper.log" 2>&1 </dev/null &
    echo $! >"$SB/keeper.pid"; cd "$REPO"
    say "keeper pid $(cat "$SB/keeper.pid") (log $SB/logs/keeper.log)"
  fi
fi

# 6. verify through Cloudflare (DoH so a cached A record on this Mac does not fool the check)
for i in $(seq 1 30); do
  if curl -sf -m 8 --doh-url https://1.1.1.1/dns-query "https://$HOST/health" -o "$SB/logs/health.json"; then
    say "https://$HOST/health OK through the tunnel: $(head -c 120 "$SB/logs/health.json")"; exit 0
  fi
  sleep 4
done
echo "https://$HOST/health not reachable yet; check $SB/logs/tunnel.log" >&2; exit 1
