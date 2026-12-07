#!/usr/bin/env bash
# Deploy embr to the AWS box (embr-box, ubuntu@13.229.2.221). Run from the Mac, repo root or anywhere:
#
#   ops/deploy/deploy.sh                    # sync + install + (re)start embr-api
#   SERVICES=api,agent,keeper ops/deploy/deploy.sh  # also (re)start embr-keeper (the keeper runs on the box)
#   SERVICES=api,agent ops/deploy/deploy.sh   # also start embr-agent (MCP door, 127.0.0.1:8790)
#   SKIP_SYNC=1 ops/deploy/deploy.sh        # only rewrite env files / keys and restart
#
# What it does:
#   1. rsync the repo to /opt/embr as user embr (excludes target, node_modules, .git, .claude,
#      keys and env files), so the box never receives a secret through the repo copy
#   2. bun install --production as embr
#   3. scp the keys a service needs into a private staging dir, install them in
#      /etc/embr/secrets (mode 600, owner embr), then delete the staging copies
#   4. write /etc/embr/<service>.env from ops/deploy/env/*.template, with the Helius URL read from
#      the Mac keychain at deploy time (never printed, never stored in the repo)
#   5. install the systemd units, daemon-reload, enable + restart the selected services
#   6. check http://127.0.0.1:8787/health on the box
# Secrets are never echoed: the Helius key only travels inside the env file over ssh.
set -euo pipefail

HOST="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
KEYS_DIR="${EMBR_KEYS_DIR:-$HOME/.config/embr/keys}"
SERVICES="${SERVICES:-api}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
SSH=(ssh -i "$SSH_KEY" -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new "$HOST")
BUN=/home/embr/.bun/bin/bun

say() { printf '[deploy] %s\n' "$*"; }
has() { [[ ",$SERVICES," == *",$1,"* ]]; }

[[ -f "$SSH_KEY" ]] || { echo "missing ssh key $SSH_KEY" >&2; exit 1; }
# never two keepers: refuse to start the box keeper while a Mac standby keeper (takeover.sh) runs
if has keeper && [[ -f "$HOME/.config/embr/standby/keeper.pid" ]] && kill -0 "$(cat "$HOME/.config/embr/standby/keeper.pid")" 2>/dev/null; then
  echo "a Mac standby keeper is running (ops/standby/takeover.sh); run ops/standby/handback.sh instead" >&2; exit 1
fi

# Helius URL from the keychain (macOS); never printed
HELIUS_KEY="$(security find-generic-password -s embr.helius-api-key -a api-key -w 2>/dev/null || true)"
[[ -n "$HELIUS_KEY" ]] || { echo "Helius key not found in the keychain (embr.helius-api-key)" >&2; exit 1; }
HELIUS_URL="https://devnet.helius-rpc.com/?api-key=${HELIUS_KEY}"
# files PUT token (reader only); never printed
FILES_TOKEN=""
if has reader; then
  FILES_TOKEN="$(security find-generic-password -s embr.files-put-token -a put-token -w 2>/dev/null || true)"
  [[ -n "$FILES_TOKEN" ]] || { echo "files PUT token not found in the keychain (embr.files-put-token)" >&2; exit 1; }
fi

# agent pair secret (shared by embr-api and embr-agent); never printed. Created once, kept in the
# keychain, so redeploying either service keeps the two env files in step.
PAIR_SECRET=""
if has api || has agent; then
  PAIR_SECRET="$(security find-generic-password -s embr.agent-pair-secret -a secret -w 2>/dev/null || true)"
  if [[ -z "$PAIR_SECRET" ]]; then
    security add-generic-password -s embr.agent-pair-secret -a secret -w "$(openssl rand -hex 32)"
    PAIR_SECRET="$(security find-generic-password -s embr.agent-pair-secret -a secret -w)"
  fi
fi

# ---- 1. sync
if [[ -z "${SKIP_SYNC:-}" ]]; then
  say "rsync $REPO -> $HOST:/opt/embr"
  rsync -az --delete \
    --rsync-path="sudo -u embr rsync" \
    -e "ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new" \
    --exclude '.git/' --exclude '.claude/' --exclude 'node_modules/' --exclude 'target/' \
    --exclude '**/target/' --exclude '.anchor/' --exclude 'test-ledger/' \
    --exclude '*.pem' --exclude '.env' --exclude '.env.*' --exclude 'keys/' --exclude '*keypair*.json' \
    --exclude 'apps/web/dist/' --exclude '.DS_Store' --exclude 'CLAUDE.md' --exclude '.worktrees/' \
    "$REPO/" "$HOST:/opt/embr/"

  # ---- 2. install
  say "bun install --production (as embr)"
  "${SSH[@]}" "cd /opt/embr && sudo -u embr -H $BUN install --production 2>&1 | tail -3"
fi

# ---- 3. keys (only the ones the selected services need)
KEYS=()
has api && KEYS+=(faucet-op.json)
# the keeper also signs as Config admin (demo listing, set_markets, roll); that key can no longer
# upgrade the programs: upgrades need embr-upgrade-devnet, which never leaves the Mac (Dec 7)
has keeper && KEYS+=(keeper.json embr-admin-devnet.json)
has reader && KEYS+=(poster-standby.json)
has agent && KEYS+=(agent-gas.json)
if ((${#KEYS[@]})); then
  "${SSH[@]}" 'install -d -m 700 "$HOME/.embr-incoming"'
  for k in "${KEYS[@]}"; do
    [[ -f "$KEYS_DIR/$k" ]] || { echo "missing key $KEYS_DIR/$k" >&2; exit 1; }
    scp -q -p -i "$SSH_KEY" "$KEYS_DIR/$k" "$HOST:.embr-incoming/$k"
    "${SSH[@]}" "sudo install -m 600 -o embr -g embr \"\$HOME/.embr-incoming/$k\" /etc/embr/secrets/$k && shred -u \"\$HOME/.embr-incoming/$k\""
    say "key $k -> /etc/embr/secrets (600, embr)"
  done
fi

# ---- 4. env files (Helius URL filled in here, sent over ssh stdin)
write_env() {
  local name="$1" tpl="$REPO/ops/deploy/env/$1.env.template"
  [[ -f "$tpl" ]] || { echo "missing $tpl" >&2; exit 1; }
  sed -e "s#__HELIUS_URL__#${HELIUS_URL}#g" -e "s#__FILES_TOKEN__#${FILES_TOKEN}#g" -e "s#__AGENT_PAIR_SECRET__#${PAIR_SECRET}#g" "$tpl" | "${SSH[@]}" "sudo install -m 600 -o root -g root /dev/stdin /etc/embr/$name.env"
  say "env /etc/embr/$name.env written"
}
has api && write_env embr-api
has keeper && write_env embr-keeper
has reader && write_env embr-reader
has agent && write_env embr-agent

# ---- 5. units
say "install systemd units"
"${SSH[@]}" "sudo install -d -o embr -g embr -m 750 /var/lib/embr /var/lib/embr/api /var/lib/embr/keeper /var/lib/embr/reader /var/lib/embr/readings /var/lib/embr/archive /var/lib/embr/learn && \
  sudo install -d -o embr -g embr -m 700 /etc/embr/secrets/agents && \
  for u in embr-api embr-keeper embr-reader embr-agent; do sudo install -m 644 /opt/embr/ops/deploy/systemd/\$u.service /etc/systemd/system/\$u.service; done && \
  sudo systemctl daemon-reload"
for s in api keeper reader agent; do
  if has "$s"; then
    "${SSH[@]}" "sudo systemctl enable --quiet embr-$s && sudo systemctl restart embr-$s"
    say "embr-$s restarted"
  fi
done

# ---- 6. check
if has api; then
  say "waiting for embr-api /health"
  for i in $(seq 1 20); do
    if "${SSH[@]}" "curl -sf -m 5 http://127.0.0.1:8787/health >/dev/null"; then
      "${SSH[@]}" "curl -s -m 5 http://127.0.0.1:8787/health | head -c 600; echo"
      say "embr-api is up"
      exit 0
    fi
    sleep 2
  done
  "${SSH[@]}" "sudo journalctl -u embr-api -n 40 --no-pager"
  echo "embr-api did not come up" >&2
  exit 1
fi
