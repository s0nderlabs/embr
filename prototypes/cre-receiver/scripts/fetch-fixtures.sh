#!/usr/bin/env bash
# Dumps Chainlink's CRE mock forwarder (the program `cre workflow simulate`
# targets on devnet) into target/fixtures for the LiteSVM test. Third-party
# binary: kept out of git (target/ is ignored).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/fixtures
for i in 1 2 3 4; do
  solana program dump -u devnet 7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK target/fixtures/mock_forwarder.so && break
  sleep $((i * 3))
done
ls -la target/fixtures
