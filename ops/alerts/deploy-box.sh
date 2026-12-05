#!/usr/bin/env bash
# Install the PRIMARY alert checker on the box (embr-alerts.service + .timer, every 10 min).
# Ships only ops/alerts and the two units (never the whole repo), writes /etc/embr/embr-alerts.env
# with the Helius URL and the Telegram bot token/chat read from the Mac keychain (never printed).
#
#   ops/alerts/deploy-box.sh            install/update, enable the timer, run once now
set -euo pipefail
HOST="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
SSH=(ssh -i "$SSH_KEY" -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new "$HOST")
kc() { security find-generic-password -s "$1" -a "$2" -w 2>/dev/null || true; }
HELIUS_KEY="$(kc embr.helius-api-key api-key)"; TG_TOKEN="$(kc embr.telegram-alert-token token)"; TG_CHAT="$(kc embr.telegram-alert-chat chat)"
[[ -n "$HELIUS_KEY" && -n "$TG_TOKEN" && -n "$TG_CHAT" ]] || { echo "missing keychain item (helius / telegram token / chat)" >&2; exit 1; }

rsync -az --rsync-path="sudo -u embr rsync" -e "ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new" \
  "$REPO/ops/alerts/" "$HOST:/opt/embr/ops/alerts/"
rsync -az --rsync-path="sudo -u embr rsync" -e "ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new" \
  "$REPO/ops/deploy/systemd/embr-alerts.service" "$REPO/ops/deploy/systemd/embr-alerts.timer" "$HOST:/opt/embr/ops/deploy/systemd/"
sed -e "s#__HELIUS_URL__#https://devnet.helius-rpc.com/?api-key=${HELIUS_KEY}#" -e "s#__TELEGRAM_TOKEN__#${TG_TOKEN}#" -e "s#__TELEGRAM_CHAT__#${TG_CHAT}#" \
  "$REPO/ops/deploy/env/embr-alerts.env.template" | "${SSH[@]}" "sudo install -m 600 -o root -g root /dev/stdin /etc/embr/embr-alerts.env"
"${SSH[@]}" "sudo install -d -o embr -g embr -m 750 /var/lib/embr/alerts && \
  sudo install -m 644 /opt/embr/ops/deploy/systemd/embr-alerts.service /etc/systemd/system/embr-alerts.service && \
  sudo install -m 644 /opt/embr/ops/deploy/systemd/embr-alerts.timer /etc/systemd/system/embr-alerts.timer && \
  sudo systemctl daemon-reload && sudo systemctl enable --now --quiet embr-alerts.timer && \
  sudo systemctl start embr-alerts.service; sudo journalctl -u embr-alerts -n 8 --no-pager -o cat; systemctl list-timers embr-alerts.timer --no-pager | head -3"
