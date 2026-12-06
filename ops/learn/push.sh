#!/usr/bin/env bash
# Push refreshed Learn data to the live API without a commit or a restart.
#   ops/learn/push.sh [<dir>]      (default ~/.local/state/embr/learn)
# Validates first (ops/learn/check.ts); on any failure nothing is sent and the box keeps its last
# good files. Each file is copied to the box, its sha256 is compared with the local one, and only
# then is it swapped into /var/lib/embr/learn (EMBR_LEARN_DIR) with one rename. The API reads it on
# the next request; a file it cannot validate is ignored there too, so a bad push never blanks a page.
set -euo pipefail
# resolve the folder against the caller's cwd before moving to the repo root
DIR="$(cd "${1:-$HOME/.local/state/embr/learn}" && pwd)"
cd "$(dirname "$0")/../.."
bun ops/learn/check.ts "$DIR"
HOST="${EMBR_HOST:-ubuntu@13.229.2.221}"
SSH_KEY="${EMBR_SSH_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
BOX=(ops/standby/box-ssh.sh)   # remote commands only (no stdin): it refreshes the box allow-list and retries
"${BOX[@]}" true               # preflight, so the scp below is let in after an IP rotation
pushed=0
for f in news.json news-meta.json who-runs-on-what.json labs.json; do
  [ -f "$DIR/$f" ] || continue
  sum="$(shasum -a 256 "$DIR/$f" | cut -d' ' -f1)"
  scp -q -i "$SSH_KEY" -o BatchMode=yes -o ConnectTimeout=15 "$DIR/$f" "$HOST:/tmp/embr-learn-$f"
  "${BOX[@]}" "set -e; [ \"\$(sha256sum /tmp/embr-learn-$f | cut -d' ' -f1)\" = $sum ] || { echo 'checksum mismatch: $f' >&2; exit 1; }; \
    sudo install -o embr -g embr -m 640 /tmp/embr-learn-$f /var/lib/embr/learn/.$f.new && \
    sudo -u embr mv -f /var/lib/embr/learn/.$f.new /var/lib/embr/learn/$f && rm -f /tmp/embr-learn-$f"
  echo "pushed $f"
  pushed=$((pushed + 1))
done
[ "$pushed" -gt 0 ] || { echo "push: nothing to push in $DIR" >&2; exit 1; }
