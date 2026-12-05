#!/usr/bin/env bash
# Install (or reload) embr's Mac launchd jobs into ~/Library/LaunchAgents and verify them.
#   ops/launchd/install.sh                 all five jobs
#   ops/launchd/install.sh embr-cre        one job
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/Library/Logs/embr" "$HOME/Library/LaunchAgents"
jobs=("${@:-embr-cre embr-alerts embr-alerts-pull embr-archive-sync embr-daily}")
for j in ${jobs[@]}; do
  label="xyz.s0nderlabs.$j"; dst="$HOME/Library/LaunchAgents/$label.plist"
  plutil -lint "$DIR/$label.plist" >/dev/null
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  install -m 644 "$DIR/$label.plist" "$dst"
  launchctl bootstrap "gui/$(id -u)" "$dst"
  echo "$label: $(launchctl print "gui/$(id -u)/$label" | grep -E '^\s*state = ' | head -1 | xargs)"
done
