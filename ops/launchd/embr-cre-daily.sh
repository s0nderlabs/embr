#!/usr/bin/env bash
# Daily CRE run on the Mac (launchd xyz.s0nderlabs.embr-cre, 07:45 WIB = 00:45 UTC):
# `cre workflow simulate embr-fix --broadcast` posts yesterday's fix for H100, H200, B200 through
# the CRE mock forwarder into embr::on_report (docs/CRE.md section 7). The decision is made on
# chain, not on the CLI's exit code: after each attempt ops/alerts/fix-status.ts reads the three
# GpuIndex accounts. Missing GPUs are retried every 5 min until 01:20 UTC (the reader publishes the
# evidence at 00:30; a GPU already posted only fails preflight with DayNotNext, no fee). A day that
# did not price (CARRY) is left to the standby poster. Telegram: one summary line on success, one
# CRE_FAILED alert otherwise (the box's standby poster still posts or carries at 01:30 UTC).
#
#   ops/launchd/embr-cre-daily.sh                 the daily run
#   EMBR_CRE_DRY=1 ops/launchd/embr-cre-daily.sh  no --broadcast, one attempt, alert marked [dry]
set -uo pipefail
export PATH="$HOME/.cre/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LOGDIR="$HOME/Library/Logs/embr"; mkdir -p "$LOGDIR"
DAY="${EMBR_CRE_DAY:-$(date -u -v-1d +%F)}"
LOG="$LOGDIR/cre-$DAY.log"
DRY="${EMBR_CRE_DRY:-}"
ts() { date -u +%FT%TZ; }
say() { echo "$(ts) $*" | tee -a "$LOG"; }
notify() { bun "$REPO/ops/alerts/notify.ts" "[embr mac] $*" >>"$LOG" 2>&1 || say "telegram send failed"; }

say "cre daily for $DAY${DRY:+ (dry)}"
status() { bun "$REPO/ops/alerts/fix-status.ts" --day "$DAY" 2>>"$LOG"; }
if [[ -z "$DRY" ]] && st="$(status)"; then
  say "already on-chain:"; echo "$st" | tee -a "$LOG"; exit 0
fi

attempt=0; out=""
while :; do
  attempt=$((attempt + 1))
  say "attempt $attempt"
  args=(workflow simulate embr-fix --target staging-settings --non-interactive --trigger-index 0)
  [[ -z "$DRY" ]] && args+=(--broadcast)
  out="$(cd "$REPO/apps/cre" && cre "${args[@]}" 2>&1)"; rc=$?
  echo "$out" >>"$LOG"
  say "cre exit $rc"
  [[ -n "$DRY" ]] && break
  st="$(status)"; src=$?
  echo "$st" | tee -a "$LOG"
  if [[ $src -eq 0 ]]; then
    sigs="$(echo "$out" | grep -Eo '(H100|H200|B200) txHash=[1-9A-HJ-NP-Za-km-z]+' | sed 's/txHash=//' | awk '{printf "%s %s..%s  ", $1, substr($2,1,6), substr($2,length($2)-5)}')"
    notify "CRE posted $DAY: $(echo "$st" | awk '{printf "%s=%s ", $1, $4}')${sigs:+ tx: $sigs}"
    exit 0
  fi
  if [[ $src -eq 3 ]]; then
    # GPUs whose day did not price (CARRY) are the standby poster's job (carry_fix at 01:30 UTC)
    carry_n="$(echo "$out" | grep -c 'day did not price (CARRY)' || true)"
    miss_n="$(echo "$st" | grep -c ' missing' || true)"
    if [[ "$miss_n" -le "$carry_n" ]]; then
      notify "CRE $DAY: $(echo "$st" | awk '{printf "%s=%s ", $1, $3}')(CARRY days are left to the standby poster at 01:30 UTC)"
      exit 0
    fi
  else
    # exit 1 (RPC error, throw): the on-chain state is unknown, never read it as a CARRY outcome
    say "fix-status failed (exit $src), on-chain state unknown"
  fi
  # the clock is the cap (01:20 UTC, as the header says); the attempt cap is only a runaway guard
  if [[ $attempt -ge 12 || "$(date -u +%H%M)" > "0120" ]]; then break; fi
  say "missing on-chain, retry in 5 min"; sleep 300
done

why="$(echo "$out" | grep -E 'REFUSED|workflow execution failed|Error|error' | tail -3 | cut -c1-300 | tr '\n' ' ')"
notify "ALERT CRE_FAILED${DRY:+ [dry]} $DAY after $attempt attempt(s): ${why:-see $LOG}. The box standby poster posts or carries at 01:30 UTC."
exit 1
