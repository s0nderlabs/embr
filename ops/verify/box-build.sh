#!/usr/bin/env bash
# Runs ON the build box (x86_64 Linux + docker). Builds the embr program deterministically with
# solana-verify inside the pinned Agave 4.1.2 image and prints the hashes.
# Usage (from the Mac): ssh box "bash -s -- <src-dir>" < ops/verify/box-build.sh
# <src-dir> holds a `git archive` of one commit (the workspace root: Cargo.toml + Cargo.lock).
set -euo pipefail

SRC="${1:?usage: box-build.sh <src-dir>}"
LIB=embr
AGAVE=4.1.2
# Bytecode target. solana-verify defaults to sbpf v0, which devnet/mainnet no longer accept for
# deploys ("sbpf_version required by the executable ... not enabled"); anchor build targets v3.
ARCH=v3
SV_VERSION=0.6.1
SV="${SOLANA_VERIFY:-$HOME/verify/bin/solana-verify}"
# Digest solana-verify v0.6.1 pins for Agave 4.1.2 (src/image_config.rs). Same image either way:
# with [workspace.metadata.cli] solana = "4.1.2" in Cargo.toml the tool picks it itself, without it
# we pass it as --base-image.
IMAGE="solanafoundation/solana-verifiable-build@sha256:2e0b78f44ee76612e9260c7c988570c5e14de6fbd93e0ab07115ec7054473b4f"

# Pinned sha256 of the solana-verify v0.6.1 linux binary (recorded at the Dec 6 rehearsal; see
# README). The binary is accepted only if it matches, whether freshly downloaded or already present.
SV_SHA256=84ce80114c827caac43ea8c7cb0a92147a8a933a1783e2dccfbf7ab9de75904e
if [ ! -x "$SV" ]; then
  mkdir -p "$(dirname "$SV")"
  base="https://github.com/Ellipsis-Labs/solana-verifiable-build/releases/download/v$SV_VERSION"
  curl -fsSL -o "$SV" "$base/solana-verify-$SV_VERSION-linux"
  chmod +x "$SV"
fi
have=$(sha256sum "$SV" | awk '{print $1}')
[ "$have" = "$SV_SHA256" ] || { echo "solana-verify at $SV is not the pinned v$SV_VERSION binary" >&2; exit 1; }

cd "$SRC"
[ -f Cargo.lock ] || { echo "Cargo.lock missing in $SRC" >&2; exit 1; }

BASE=()
if grep -q '^\[workspace\.metadata\.cli\]' Cargo.toml; then
  grep -A3 '^\[workspace\.metadata\.cli\]' Cargo.toml | grep -q "solana = \"$AGAVE\"" \
    || { echo "[workspace.metadata.cli] must declare solana = \"$AGAVE\" (the image logged below)" >&2; exit 1; }
  echo "image: picked by solana-verify from [workspace.metadata.cli]"
else
  BASE=(--base-image "$IMAGE")
  echo "image: --base-image $IMAGE"
fi

docker pull -q "$IMAGE" >/dev/null
echo "image id: $(docker image inspect --format '{{.Id}}' "$IMAGE")"
echo "solana-verify: $("$SV" --version)"
echo "sbpf arch: $ARCH"
echo "source commit: $(cat .source-commit 2>/dev/null || echo unknown)"

t0=$(date +%s)
"$SV" build --library-name "$LIB" --arch "$ARCH" "${BASE[@]}" 2>&1 | tee build.log
t1=$(date +%s)

SO="target/deploy/$LIB.so"
[ -f "$SO" ] || { echo "no $SO produced" >&2; exit 1; }
echo "build seconds: $((t1 - t0))"
echo "so bytes: $(stat -c %s "$SO")"
echo "so sha256: $(sha256sum "$SO" | awk '{print $1}')"
echo "executable hash: $("$SV" get-executable-hash "$SO")"
