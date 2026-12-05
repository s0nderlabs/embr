#!/usr/bin/env bash
# Dump the Phoenix Legacy program from devnet into fixtures/ for the LiteSVM tests.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p fixtures
for i in 1 2 3 4 5; do
  solana program dump -u devnet PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY fixtures/phoenix.so && break
  sleep $((i * 3))
done
shasum -a 256 fixtures/phoenix.so
