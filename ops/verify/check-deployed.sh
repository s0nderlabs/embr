#!/usr/bin/env bash
# Runs on the Mac. Hashes the embr program as deployed on devnet the way `solana-verify
# get-program-hash` does (sha256 of the program data, trailing zero bytes stripped) and compares
# it with an expected executable hash (from freeze-build.sh). Exit 0 only on a match.
# Usage: ops/verify/check-deployed.sh <expected-hash>   RPC: EMBR_RPC_URL, else Helius from the
# keychain, else the public devnet RPC. The RPC URL is never printed.
set -euo pipefail

PROGRAM_ID=embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj
WANT="${1:?usage: check-deployed.sh <expected-executable-hash>}"
RPC="${EMBR_RPC_URL:-}"
if [ -z "$RPC" ]; then
  k=$(security find-generic-password -s embr.helius-api-key -a api-key -w 2>/dev/null || true)
  RPC=${k:+https://devnet.helius-rpc.com/?api-key=$k}
  RPC=${RPC:-https://api.devnet.solana.com}
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# stderr is filtered: solana CLI network errors can echo the request URL (which carries the key).
if ! solana program dump -u "$RPC" "$PROGRAM_ID" "$tmp/embr.so" > /dev/null 2> "$tmp/err"; then
  sed -E 's/api-key=[^ )&"]+/api-key=<hidden>/g' "$tmp/err" >&2; exit 1
fi
have=$(python3 -I -c 'import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],"rb").read().rstrip(b"\0")).hexdigest())' "$tmp/embr.so")
echo "deployed program hash $have"
if [ "$have" = "$WANT" ]; then echo "MATCH: devnet runs the verified build"; else echo "DIFFERS from $WANT" >&2; exit 1; fi
