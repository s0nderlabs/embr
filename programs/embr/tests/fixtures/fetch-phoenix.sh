#!/usr/bin/env bash
# Dump the Phoenix Legacy program (PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY) from devnet into
# this folder for the LiteSVM trading tests (programs/embr/tests/test_trading.rs).
# RPC: $EMBR_RPC_URL, else Helius devnet with the key from the macOS keychain, else public devnet.
set -euo pipefail
cd "$(dirname "$0")"
PHOENIX=PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY
RPC="${EMBR_RPC_URL:-}"
if [ -z "$RPC" ]; then
  KEY=$(security find-generic-password -s embr.helius-api-key -a api-key -w 2>/dev/null || true)
  if [ -n "$KEY" ]; then RPC="https://devnet.helius-rpc.com/?api-key=$KEY"; else RPC=devnet; fi
fi
for i in 1 2 3 4 5; do
  solana program dump -u "$RPC" "$PHOENIX" phoenix.so >/dev/null && break
  sleep $((i * 3))
done
shasum -a 256 phoenix.so
