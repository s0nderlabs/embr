# ops/verify: verifiable build of the embr program

Goal: the program running at `embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj` on devnet is a byte-exact,
reproducible build of a public commit, checkable by anyone with `solana-verify`.

How: the build box (AWS, x86_64 Ubuntu, docker) builds the committed tree inside the pinned
Solana Foundation image, the `.so` comes back to the Mac, its sha256 is checked, and the Mac (the
only holder of the upgrade authority) deploys that exact file. After the upgrade
`solana-verify get-program-hash` on devnet must equal the build's executable hash.

| File | Runs on | What it does |
|---|---|---|
| `box-build.sh <src-dir>` | box | installs solana-verify 0.6.1 (release binary, sha256 checked) if missing, pulls the pinned image, `solana-verify build --library-name embr`, prints timing, size, sha256 and executable hash |
| `freeze-build.sh` | Mac | refuses a dirty tree, ships `git archive HEAD` to a fresh box dir, runs `box-build.sh` there, copies `embr.so` back to `~/.cache/embr/verify/<commit>/`, compares sha256 and executable hash box vs Mac, prints the deploy command. Deploys nothing |
| `check-deployed.sh [<hash>]` | Mac | dumps the deployed program and hashes it exactly like `get-program-hash` (sha256 after stripping trailing zero bytes); exit 0 only on a match. RPC URL never printed |

## Pinned toolchain

| Item | Value |
|---|---|
| solana-verify | 0.6.1 (Ellipsis-Labs/solana-verifiable-build, released 2026-12-03), linux binary sha256 `84ce80114c827caac43ea8c7cb0a92147a8a933a1783e2dccfbf7ab9de75904e` |
| Image | `solanafoundation/solana-verifiable-build@sha256:2e0b78f44ee76612e9260c7c988570c5e14de6fbd93e0ab07115ec7054473b4f` (tag `4.1.2`, the digest solana-verify 0.6.1 pins for Agave 4.1.2 in `src/image_config.rs`; 4.92 GB) |
| Inside the image | `cargo-build-sbf` 4.1.0, platform-tools v1.54 (same as the Mac: `cargo-build-sbf 4.1.0`, `platform-tools v1.54`, `solana-cli 4.1.2`), host Rust 1.95.0 for build scripts |
| Library name / mount | `--library-name embr`, mount = repo root (the workspace root with `Cargo.lock`; the tool finds `programs/embr/Cargo.toml` by library name and builds `crates/embr-math` with it) |

solana-verify needs the Agave version to pick the image. The repo does not declare it yet, so
`box-build.sh` passes the image as `--base-image`. Recommended one-line repo change (root
`Cargo.toml`, lane A's file), after which the tool picks the same digest by itself and
`verify-from-repo` / the remote OtterSec build need no extra flag:

```toml
[workspace.metadata.cli]
solana = "4.1.2"
```

## Rehearsal, Dec 6 2026 (commit ab39543, nothing deployed)

Box: AWS x86_64, 2 vCPU, 3.8 GB RAM + 4 GB swap, Ubuntu 24.04, docker 29.10.1.

| Run | How | Wall time | `.so` bytes | sha256 of file | executable hash |
|---|---|---|---|---|---|
| 1 | `box-build.sh` on `git archive ab39543`, `--base-image` digest, image pulled cold | 264 s build (+ about 1 min image pull) | 931,240 | `a2f5a060793d62f53be1cb9722c739ea7a4c158cfcb82d3b5af48ee85956d0d9` | `adc6b75f0baf88ec21f6e9c344512c7c52df809886a0fe6c29230df4e8693a73` |
| 2 | `freeze-build.sh` end to end from the Mac (fresh box dir, copy back, compare) | 4 min 21 s total, 256 s build | 931,240 | same | same |
| 3 | fresh tree + `[workspace.metadata.cli] solana = "4.1.2"` appended, no `--base-image` (tool said "Found docker image for Solana version 4.1.2", same digest, nothing new pulled) | 258 s build | 931,240 | same | same |

- Deterministic: three independent builds from clean trees gave the identical file. The Mac copy
  of run 2 matched the box byte for byte.
- Hash rule checked: `solana-verify get-program-hash` on devnet returned
  `793f7bf3a58610689560559b9638f9e58ecc28a1a2c36c5ff2de726ffd7256e1`; `solana program dump` of the
  same program hashed with trailing zero bytes stripped gives the same value (the raw 845,136 byte
  dump hashes to `ad3ef66e...`). `check-deployed.sh` uses that rule and agrees with the tool.
- The verified `.so` passes the HEAD LiteSVM suite: `cargo test -p embr --tests` inside the same
  image against the run 1 `target/deploy/embr.so` (Phoenix and mock-forwarder fixtures copied from
  the Mac): test_cre 5, test_golden 2, test_skeleton 8, test_trading 11, all 26 pass
  (`test_failures.rs` is not in ab39543 yet).
- Deployed today vs verified build (expected to differ): devnet program hash `793f7bf3...` (a Mac
  build without the trading CPI, 845,136 byte program data, last deployed slot 529793468) vs
  verified `adc6b75f...`. The Mac's own HEAD build (`target/deploy/embr.so`, 883,824 bytes, hash
  `63cb5349...`) differs too: Mac builds embed `/Users/.../.cargo/registry` paths, the container
  build does not. So the build that gets deployed must be the box's file, not a local one.

## Freeze runbook (do in this order)

1. Freeze the program code and commit it (via /seal). The tree must be clean: the box builds
   `git archive HEAD`, nothing else.
2. `ops/verify/freeze-build.sh` (about 4.5 minutes on the box once the image is cached). It ends with `OK: ... is the
   verified build of <commit>` plus the executable hash, or exits non-zero on any mismatch.
   Keep the hash: `~/.cache/embr/verify/<commit>/executable-hash.txt`.
3. On the Mac, upgrade with THAT file, never with `anchor build` / `cargo build-sbf` output (a Mac
   build embeds `/Users/...` registry paths and will never match):
   ```bash
   RPC="https://devnet.helius-rpc.com/?api-key=$(security find-generic-password -s embr.helius-api-key -a api-key -w)"
   solana program deploy -u "$RPC" --program-id embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj \
     --upgrade-authority ~/.config/embr/keys/embr-admin-devnet.json \
     ~/.cache/embr/verify/<commit>/embr.so
   ```
   `deploy` auto-extends the program data account when the file is larger.
4. `ops/verify/check-deployed.sh <executable-hash>` must print `MATCH`. Cross-check with the
   official tool from the box (public RPC is enough for one read):
   `~/verify/bin/solana-verify get-program-hash -u https://api.devnet.solana.com embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj`
5. Record commit, executable hash and the upgrade signature in the submission README.

SOL budget for step 3 (devnet rent today, `solana rent`): the upgrade writes a temporary buffer the
size of the whole file, about 2.40 SOL for the 931,240 byte verified build, refunded to the payer
when the upgrade lands, plus the permanent extend of the program data account from today's
845,136 bytes, about 0.22 SOL (0.10 SOL for the 883,824 byte Mac build). Plan the 05:00 SOL top-up
around about 2.7 SOL free at the moment of the upgrade.

## Remote verification (when the repo goes public; it is private now, do not flip it here)

Needs the commit pushed to `github.com/s0nderlabs/embr` and the program already upgraded to the
verified build (step 4 passed). The PDA upload must be signed by the upgrade authority, which only
the Mac holds. The heavy build runs on the box; the Mac only uploads the PDA.

1. On the box, prove the public repo rebuilds to the deployed hash (builds from GitHub at the
   commit, compares with devnet, uploads nothing):
   ```bash
   ~/verify/bin/solana-verify verify-from-repo -u https://api.devnet.solana.com \
     --program-id embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj \
     https://github.com/s0nderlabs/embr --commit-hash <commit> --library-name embr \
     --base-image solanafoundation/solana-verifiable-build@sha256:2e0b78f44ee76612e9260c7c988570c5e14de6fbd93e0ab07115ec7054473b4f
   ```
   Answer `n` at the "upload to chain" prompt (the box has no authority key). Drop `--base-image`
   once the `[workspace.metadata.cli]` line is committed.
2. On the Mac, install the macOS binary (checksum from the release) and upload only the PDA:
   ```bash
   mkdir -p ~/.local/bin && curl -sSLo ~/.local/bin/solana-verify https://github.com/Ellipsis-Labs/solana-verifiable-build/releases/download/v0.6.1/solana-verify-0.6.1-macos
   # compare: shasum -a 256 with solana-verify-0.6.1-macos.sha256, then chmod +x
   solana-verify verify-from-repo --skip-build -u "$RPC" \
     --program-id embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj \
     -k ~/.config/embr/keys/embr-admin-devnet.json \
     https://github.com/s0nderlabs/embr --commit-hash <commit> --library-name embr \
     [--base-image ...same digest, unless the metadata line is committed]
   ```
3. Queue OtterSec's remote build (devnet server picked from the genesis hash:
   `https://verify-devnet.osec.io`):
   ```bash
   solana-verify remote submit-job -u "$RPC" \
     --program-id embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj \
     --uploader Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6
   ```
   Explorer then shows the program as verified once the remote job matches.

Not rehearsed: steps 1 to 3 above (the repo is private, and the PDA upload is an on-chain write).
The local half (same image, same flags, same hash rule) is what the rehearsal proved.

## Box housekeeping

- Each `freeze-build.sh` run uses a fresh `~/verify/src-<commit>-<timestamp>` dir. The container
  writes `target/` as root (including a throwaway random `target/deploy/embr-keypair.json`, not the
  program key). Remove old run dirs by their exact name with `sudo rm -rf ~/verify/src-<name>`.
- `ubuntu` was added to the `docker` group for this (Dec 6). The embr API does not use docker.
- The image is 4.92 GB; the root disk had 31 GB free.

## sbpf arch (Dec 6 2026)

`solana-verify build` defaults to `--arch v0`. Devnet refuses to deploy a v0 executable
("Detected sbpf_version required by the executable which are not enabled"), while `anchor build`
targets v3, so `box-build.sh` passes `--arch v3`. Anyone re-running the verification (locally or the
OtterSec remote job) must pass the same `--arch v3`, or the hash will not match. The first freeze at
d84db36 (v0, executable hash 15f28757...) was never deployed for this reason.

