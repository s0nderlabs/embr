#!/usr/bin/env bash
# ssh to the embr box from the Mac, surviving a rotated public IP: on failure it runs
# allow-my-ip.sh once (refreshes the box security group) and retries. Same arguments as the
# remote command part of ssh. Used by the Mac's launchd jobs (pull-box-log, archive-sync).
#   ops/standby/box-ssh.sh '<remote command>'
# Env: EMBR_HOST (default ubuntu@13.229.2.221), EMBR_SSH_KEY (default ~/.config/embr/keys/embr-box.pem)
set -uo pipefail
HOST="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
run() { ssh -i "$SSH_KEY" -o ConnectTimeout=15 -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$HOST" "$@"; }
run "$@" && exit 0
"$(dirname "$0")/allow-my-ip.sh" >&2 || true
run "$@"
