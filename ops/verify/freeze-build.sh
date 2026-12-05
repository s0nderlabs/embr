#!/usr/bin/env bash
# Runs on the Mac at freeze. Ships the committed HEAD tree to the build box, builds it there with
# solana-verify (ops/verify/box-build.sh), copies the .so back and checks it byte for byte.
# Deploys nothing: it prints the deploy command for the upgrade authority to run.
# Env: EMBR_BOX (ubuntu@13.229.2.221), EMBR_BOX_KEY (~/.config/embr/keys/embr-box.pem),
#      EMBR_VERIFY_OUT (~/.cache/embr/verify), ALLOW_DIRTY=1 to skip the clean-tree check (rehearsal only).
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
BOX="${EMBR_BOX:-ubuntu@13.229.2.221}"
KEY="${EMBR_BOX_KEY:-$HOME/.config/embr/keys/embr-box.pem}"
PROGRAM_ID=embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj
SSH=(ssh -i "$KEY" -o ConnectTimeout=15 -o ServerAliveInterval=30 "$BOX")

if [ -n "$(git status --porcelain)" ] && [ "${ALLOW_DIRTY:-0}" != 1 ]; then
  echo "working tree not clean: the verified build must equal a commit (git archive HEAD ships only HEAD)" >&2
  exit 1
fi
C=$(git rev-parse HEAD)
OUT="${EMBR_VERIFY_OUT:-$HOME/.cache/embr/verify}/$C"
mkdir -p "$OUT"
# Fresh dir per run, never reuse or delete: a stale target/ must not leak into the build.
REMOTE="verify/src-$C-$(date +%Y%m%d%H%M%S)"

echo "commit $C -> $BOX:$REMOTE"
"${SSH[@]}" "mkdir -p $REMOTE"
git archive --format=tar HEAD | "${SSH[@]}" "tar -x -C $REMOTE && echo $C > $REMOTE/.source-commit"
scp -q -i "$KEY" ops/verify/box-build.sh "$BOX:verify/box-build.sh"
"${SSH[@]}" "bash verify/box-build.sh $REMOTE" < /dev/null | tee "$OUT/box-build.log"

scp -q -i "$KEY" "$BOX:$REMOTE/target/deploy/embr.so" "$OUT/embr.so"
box_sha=$(awk '/^so sha256:/{print $3}' "$OUT/box-build.log")
box_exe=$(awk '/^executable hash:/{print $3}' "$OUT/box-build.log")
mac_sha=$(shasum -a 256 "$OUT/embr.so" | awk '{print $1}')
# solana-verify's executable/program hash = sha256 of the bytes with trailing zero bytes stripped.
mac_exe=$(python3 -I -c 'import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],"rb").read().rstrip(b"\0")).hexdigest())' "$OUT/embr.so")

echo
echo "box  sha256          $box_sha"
echo "mac  sha256          $mac_sha"
echo "box  executable hash $box_exe"
echo "mac  executable hash $mac_exe"
if [ "$box_sha" != "$mac_sha" ] || [ "$box_exe" != "$mac_exe" ]; then
  echo "MISMATCH: the copied file is not the file the box built. Do not deploy." >&2
  exit 1
fi
printf '%s\n' "$box_exe" > "$OUT/executable-hash.txt"
echo "OK: $OUT/embr.so is the verified build of $C"
echo
echo "Deploy (upgrade authority, Mac only, this exact file; auto-extends if larger):"
echo "  solana program deploy -u \"\$RPC\" --program-id $PROGRAM_ID \\"
echo "    --upgrade-authority ~/.config/embr/keys/embr-admin-devnet.json $OUT/embr.so"
echo "Then: ops/verify/check-deployed.sh $box_exe"
