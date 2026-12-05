#!/usr/bin/env bash
# Dump the two programs the embr-resolve LiteSVM tests run against, straight from devnet:
#   pm-AMM               GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y (sparkfun-labs/pm-amm)
#   Metaplex Token Meta  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s (launch_bet_vault CPIs it)
# RPC: $EMBR_RPC_URL, else Helius devnet with the key from the macOS keychain, else public devnet.
set -euo pipefail
cd "$(dirname "$0")"
RPC="${EMBR_RPC_URL:-}"
if [ -z "$RPC" ]; then
  KEY=$(security find-generic-password -s embr.helius-api-key -a api-key -w 2>/dev/null || true)
  if [ -n "$KEY" ]; then RPC="https://devnet.helius-rpc.com/?api-key=$KEY"; else RPC=devnet; fi
fi
dump() {
  for i in 1 2 3 4 5; do
    solana program dump -u "$RPC" "$1" "$2" >/dev/null && return 0
    sleep $((i * 3))
  done
  return 1
}
dump GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y pm_amm.so
dump metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s mpl_token_metadata.so
shasum -a 256 pm_amm.so mpl_token_metadata.so
