# Chainlink CRE on Solana: how embr's daily fix is written by a CRE workflow

Status, Dec 5 2026: **the production workflow writes into `embr::on_report` on Solana devnet.**
`apps/cre/embr-fix` fetches the published evidence file for a GPU and day, recomputes it with the
method code itself, and writes `{gpu_id, day, values, held_mask, evidence_hash}` through Chainlink's
mock forwarder into embr (`cre workflow simulate --broadcast`; Deploy Access is not enabled for the
org). Proof tx (section 1): day 2026-10-01 on the demo-clock index `dH100`, flag CRE set.

The P1 prototype (a separate receiver program, sections 1 and 9) proved the forwarder path first;
it is kept for reference and its devnet program can be closed (section 8).

Sources: docs.chain.link/cre (Solana write guide, forwarder directory, SDK reference, read via
context7 and the browser on Dec 5), and the forwarder source in `smartcontractkit/chainlink-solana`
(`contracts/programs/keystone-forwarder`, `mock-forwarder`, branch `develop`), read to pin the byte
layout. Everything below marked "observed" was measured on devnet or in LiteSVM, not taken from docs.

## 1. Devnet proof

### 1.1 embr::on_report (production workflow, recompute path)

| What | Value |
|---|---|
| Proof tx | `wy8ZLTmUqaqESSuuy3FPqmapFnPRga57nKnVEL6h28pjaFgzGeebCUquY4xEMtqDxbxhaTz4SjbcnRauxX8chPC` |
| Index | `dH100` (demo clock, 600 s days with real dates), GpuIndex `CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT` |
| Day | `20727` (2026-10-01), recomputed from the published `evidence/2026-10-01/H100.json` and its previous day's file |
| Path | transmitter `AZJXHAixkBc24gtpNFmPBCiSSuBNXZ9g7ypi72gviZSe` -> mock forwarder `report` -> `embr::on_report` (FixPosted with 6 values, slot flag CRE) |
| Compute | whole tx 17,877 CU, `on_report` 9,057 CU; fee 5,000 lamports |
| Run | `bun scripts/proof-demo.ts` (section 7) |

`ops/addresses.devnet.json` (`cre`, `proofs`) records the roles in force (mock forwarder, transmitter
pin, simulator owner `0xaa..aa` and name `"6974fe65d6"`) and notes that later `dH100` days were posted
by the keeper's demo role. Read the newest day back with `bun scripts/read-fix.ts --gpu dH100 --latest` (a demo day stays in the 96-slot ring for about 16 hours; a real day for 96 days, so `--day N` works for recent days only).

### 1.2 P1 prototype receiver (retired)

| What | Value |
|---|---|
| Receiver prototype program | `8DqKWo8ihN85eKCWXMK9M3evbWS1yoohTRy33oPXs3G5` (upgrade authority = embr admin) |
| Receiver config PDA (`["cfg"]`) | `cx1LSEYkXwKsVWH8LnqjQuF3nv7GRpRYY3SDKvQkNTW` |
| Fix PDA (`["fix", "H100SXM\0"]`) | `6BgAgsCmvNnJEhnLLFwYYbkhfirKsVbxZVqtN84X6P84` |
| Simulator transmitter key | `AZJXHAixkBc24gtpNFmPBCiSSuBNXZ9g7ypi72gviZSe` (`~/.config/embr/keys/cre-sim-devnet.json`) |
| Deploy tx | `2oh45huYy53ZqWBVU6MwYGAnN6mzS3bYgXkwe3NQP53UbvwC7GZn9ZpstUtwZoY8FRC7MGQTVwr6MKrPq9BhH37a` |
| Upgrade tx (adds transmitter pin) | `3P9rj86fjzSNHGz1MSf4qxeuy4cC1eeEc2ZiAmT3ZssJxakoFKhZu99qFtsC8SHLK9kkW3CokFFH14Rwz2weG8JJ` |
| Report 1 (no identity checks) | `4X3aZkjs1ftHAMpGDGUjMCNrK1gx93G3Byi7p1vrKGNLQgBphenmgqyzgbNnGBFdyy48o5xLYSMQ7nnM9bkn7L6N` |
| Report 2 (owner + name checks on) | `2TwwWN4wRTD1FC8ncjoFjbhtAVs6Y7DoaxXvBiVkhXsZRkwiPoSVsJ5TdUXFAVQ66gHBa5vr1vNhyigujNxa6EHY` |
| Report 3 (refactored workflow) | `4vShzAp1Xz3E4gPBKuzu5MSK99xb6haobN1hnWbRcbrMD33u3DGoZnejGmd1Kao6hc9kEyXM32rLLDDnfjvJQ2ey` |
| Report 4 (owner + name + transmitter pin) | `5ZxJWENzHfuiAhmXKVJRdaZf438uN7RD46RuyukoWfuUcbrRzdoK3h9AVdKVPjqwvyu9kA2Utobq6xhQdntdW918` |
| Negative (wrong expected owner) | no tx: preflight failed with `WrongWorkflowOwner` (6002), CLI printed `txStatus=FATAL receiver=REVERTED fee=0` |

Read back after report 4 (with the prototype's own read-back script, since replaced by the embr
`read-fix.ts`): gpu `H100SXM`, day `20791` (2026-12-04), values `[5560000]` ($5.56, Verda H100 SXM5
on-demand per GPU, cent rounded; reports 1 to 4 read one live Verda page with an early rule, the
median over every instance size; the production workflow instead recomputes published evidence,
section 4.4),
evidence hash `7607704b...e6f664`, workflow_cid `11..11`, workflow_name `"6974fe65d6"`,
workflow_owner `0xaa..aa`, report_id `0001`, metadata_len 64, count 4.

Compute: whole tx 31,207 CU, our on_report 20,940 CU (with the sysvar check). Fee 5,000 lamports per
report, paid by the transmitter.

## 2. Addresses

| Name | Value |
|---|---|
| Chain selector, Solana devnet | `16423721717087811551` (mainnet `124615329519749607`). Keep it a string in JSON |
| Mock forwarder (simulate) program / state | `7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK` / `5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7` (same program id on mainnet, state `jhCjuD4Z3V7HeSUChMRpkRwpw6B9yC63mxDMv8SdLNX`) |
| Keystone forwarder (deployed workflows), devnet program / state | `CXsKEJcs25TQEYU2e5jZ8QTPE3ffMLZhH6BWHrdcCCB5` / `8QoomCQyPSkJ8WopJbX9B4HyvrFzziwvJdU8hZE6DCr9` (state checked on devnet: owner = that program) |
| Keystone forwarder, mainnet | `GFrSSvQXaVGkc6Nrr8y2msie6pivJkR1s2EnDk4et294` / `9FgdPyU28bGMCuJyD34pzw9W7Ys36ziLbT9cbZtsaraV` |
| forwarder_authority for **embr** (`embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj`), mock | `8VW7mk8k2rLSyp9ZsEREA1SncAQQxRHjUhhddHK2rP5K` |
| forwarder_authority for **embr**, Keystone devnet | `EmSJisUfja7fkKGKntaLvv9VWGcCSCo1usJdc8a4Eitw` |

`forwarder_authority = PDA(["forwarder", forwarder_state, receiver_program_id], forwarder_program)`.
It depends on all three, so storing this one Pubkey in `Config.cre_forwarder` pins forwarder program,
forwarder state and our program at once. Switching mock to Keystone is one `set_roles` call.

## 3. How the forwarder calls the receiver (exact)

Source: `keystone-forwarder/src/lib.rs::report` and `mock-forwarder/src/lib.rs::report` (identical CPI
path; mock skips signature checks). Confirmed byte for byte in LiteSVM against the real mock
forwarder binary dumped from devnet, and on devnet.

**Outer instruction (sent by the transmitter):** forwarder `report(data: Vec<u8>)`, where
`data = n_signatures u8 | signatures n*65 | raw_report | report_context 96`.

`raw_report` layout:

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | version |
| 1 | 32 | workflow_execution_id |
| 33 | 4 | timestamp |
| 37 | 4 | don_id |
| 41 | 4 | don_config_version |
| 45 | 32 | workflow_cid (workflow id) |
| 77 | 10 | workflow_name |
| 87 | 20 | workflow_owner |
| 107 | 2 | report_id |
| 109 | .. | Borsh `ForwarderReport { account_hash: [u8;32], payload: Vec<u8> }` |

Forwarder checks: `account_hash == sha256(concat of every remaining-account pubkey, in order)`;
Keystone also verifies `>= f+1` DON ECDSA signatures over `sha256(len(raw_report) as u8 | raw_report | report_context)`
against the `oracles_config` PDA for `(don_id, config_version)`, and refuses replays through
`execution_state` PDA `["execution_state", state, transmission_id]`,
`transmission_id = sha256(receiver_program | workflow_execution_id | report_id)`. The mock forwarder
has **no signature check and no replay protection** (we delivered the same day 4 times). The receiver
must guard itself: the prototype source now refuses any report whose day is not newer than the stored
day (`StaleDay`, 6008; LiteSVM tests `replayed_same_day_rejected`, `older_day_cannot_roll_back`).
The devnet deployment of the prototype predates that guard.

**CPI into the receiver** (`invoke_signed` with seeds `["forwarder", state, receiver_program, bump]`):

- program: the receiver
- data: `[214, 173, 18, 221, 173, 148, 151, 208]` (= `sha256("global:on_report")[..8]`, Anchor's
  default discriminator for `fn on_report`) `| borsh(Vec<u8> metadata) | borsh(Vec<u8> report)`
- accounts, in order:
  - 0 `forwarder_state`: read-only, not signer
  - 1 `forwarder_authority`: read-only, **signer** (the PDA)
  - 2.. the workflow's `remainingAccounts[2..]`: `is_writable` as the workflow set it,
    **`is_signer` always false**

So: `on_report` can never see a user signer and nothing can pay rent. Every account it writes must
already exist (embr: `GpuIndex` exists from `register_gpu`, good).

**metadata (observed length 64):** `raw_report[45..109]` = `workflow_cid 32 | workflow_name 10 |
workflow_owner 20 | report_id 2`. Same 64 bytes as the EVM `onReport` metadata.

**report:** exactly the payload bytes the workflow Borsh-encoded (no wrapper).

What the simulator puts there (observed): workflow_cid = `0x11` x32, workflow_owner = `0xaa` x20
(placeholder; it is NOT derived from `CRE_ETH_PRIVATE_KEY`), report_id = `0x0001`, 4 fake
signatures. workflow_name = the ASCII of the first 10 hex chars of `sha256(workflow name)`:
`"embr-fix"` -> sha256 hex `6974fe65d6...` -> bytes `36 39 37 34 66 65 36 35 64 36`. A deployed
workflow will carry its real workflow id and owner; read them from the first real delivery
(`ReportStored` event / stored account) and set them with `set_roles`.

## 4. The interface embr::on_report implements

`OnReport` in `programs/embr/src/instructions/index.rs` has this shape (implemented and proven on
devnet, section 1.1). The forwarder puts `forwarder_state` (not a signer) at position 0, so the
earlier placeholder with a signer there could never have accepted a delivery.

### 4.1 Accounts, in this exact order

| # | Account | Constraint |
|---|---|---|
| 0 | `forwarder_state` | read-only, not signer, unchecked (pinned through #1) |
| 1 | `forwarder_authority` | **signer** (the forwarder's PDA, signed via `invoke_signed`), `== config.cre_forwarder` |
| 2 | `config` | read-only, seeds `["config"]` |
| 3 | `gpu_index` | writable, zero-copy `AccountLoader<GpuIndex>`, must already exist (`register_gpu`) |
| 4 | instructions sysvar | read-only, `address = solana_instructions_sysvar::ID` (transmitter pin) |

```rust
pub fn on_report(ctx: Context<OnReport>, metadata: Vec<u8>, report: Vec<u8>) -> Result<()>

#[derive(Accounts)]
pub struct OnReport<'info> {
    /// CHECK: forwarder state; pinned through forwarder_authority
    pub forwarder_state: UncheckedAccount<'info>,
    pub forwarder_authority: Signer<'info>,               // == config.cre_forwarder
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub gpu_index: AccountLoader<'info, GpuIndex>,        // owner + discriminator checked by the loader
    /// CHECK: address-checked; used for the transmitter pin
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}
```

`GpuIndex` is zero-copy, so a `seeds = [GPU_SEED, gpu_index.gpu_id]` constraint cannot read the
field in the accounts struct the way `Account<T>` would. Bind the account to the report instead:
in the handler, `load_mut()` and require `report.gpu_id == gpu_index.gpu_id` (the loader already
checks owner and discriminator, and only `register_gpu` creates GpuIndex accounts).

Workflow side, `remainingAccounts` = `[forwarder_state, forwarder_authority, config PDA (ro),
gpu_index PDA (writable), Sysvar1nstructions1111111111111111111111111 (ro)]`. Order matters (it is
hashed into `account_hash`). Names do not matter, positions do.

### 4.2 Report payload (Borsh, little endian)

```
gpu_id        [u8; 8]
day           u32
values        Vec<u32>      (u32 length, then each u32), 1..=16 entries, one per FRESH or HELD cloud
held_mask     u16           bit i set = values[i] is a HELD value (status uses n - popcount)
evidence_hash [u8; 32]      sha256 of the canonical evidence file (embr-evidence/1) for this GPU and day
```

The workflow's bindings (`contracts/solana/ts/generated/Embr.ts`, `writeReportFromFixReport`) are
generated from embr's IDL (`contracts/solana/src/idl/embr.json` = `packages/client/idl/embr.json`).
Only the P1 prototype used the earlier payload without `held_mask`.

### 4.3 Validation order

Proven in the prototype (LiteSVM through the real mock forwarder, and on devnet):

1. `forwarder_authority.key() == config.cre_forwarder`, else error. This is the caller check: only
   the forwarder program can sign for that PDA.
2. **Transmitter pin (needed while we only have simulate):** if `config.cre_transmitter != default`,
   load the current top-level instruction from the instructions sysvar
   (`solana_instructions_sysvar::load_current_index_checked` + `load_instruction_at_checked`, crate
   `solana-instructions-sysvar = "3"`, anchor-lang 1.2.2 does not re-export them) and require an
   account meta with `is_signer && pubkey == cfg.cre_transmitter`. Reason: the mock forwarder checks
   no signatures, so without this ANYONE can call it and our forwarder_authority PDA signs their fake
   fix. Set it to zero once the Keystone forwarder (DON signatures) is in use. Needs a
   `cre_transmitter: Pubkey` field in `Config`.
3. `metadata.len() >= 62` (accept 64). `workflow_owner = metadata[42..62]` must equal
   `config.cre_workflow_owner` when that is non-zero; `workflow_name = metadata[32..42]` must equal
   `config.cre_workflow_name` when non-zero, and a name check requires an owner check (names are only
   unique per owner, 40 bits).
4. `FixReport::try_from_slice(&report)` (strict: trailing bytes fail), `report.gpu_id == gpu_index.gpu_id`.

Then embr's own rules (not in the prototype, which only stores):

5. Exactly `post_fix` logic with flag `CRE`: `day == next_day` (this is also the replay guard on the
   mock forwarder; the prototype's `StaleDay` check stands in for it), day has ended, 1..=16 values
   on TICK in range, `held_mask` only uses bits below n, median + cent round, status from the FRESH
   count, LATE flag, write ring, emit `FixPosted`.

Keep the report struct in the IDL (reference it from an event or an account), otherwise
`cre generate-bindings solana` does not emit `writeReportFromFixReport`.

Errors the prototype uses (map them to embr's error enum): WrongForwarder, BadMetadata,
WrongWorkflowOwner, NameNeedsOwner, WrongWorkflowName, BadReport, WrongGpu, WrongTransmitter,
StaleDay.

### 4.4 The production workflow: recompute from the published evidence

A real fix is the median over every panel cloud's day value from 24 hourly readings, which one
5-minute CRE run cannot observe. So the keeper observes and CRE re-derives:

1. The reader (`apps/reader`) reads every cloud hourly and, at 00:30 UTC, publishes per GPU per day
   the canonical evidence file (`embr-evidence/1`, docs/METHOD.md) at
   `https://files.embr.s0nderlabs.com/evidence/<day>/<GPU>.json` (write-once Worker,
   `ops/files-worker`; it serves the sha256 it stored at PUT time as `x-embr-sha256`).
2. The workflow (`apps/cre/embr-fix/main.ts`, cron 00:45 UTC) fetches that file for each GPU and,
   with `checkPrev`, the previous day's file (one or two HTTP calls per GPU, under the 15-call and
   250 KB limits). `verify.ts` **recomputes** every cloud's hourly selection, OK count, day value,
   FRESH/HELD/OUT and miss count, then values, `held_mask`, n, fresh, held, median, status and action,
   with the same method code (`packages/sources` formula, bundled into the WASM). The file must be
   canonical JSON with the index method hash, and its bytes must hash to `x-embr-sha256`. HELD values
   are proven against the previous day's file. Only a 404 for that file means "no previous file"
   (holds are then read from the file and the log says `holds=file`); any other status refuses the
   GPU. Any mismatch refuses that GPU and fails the run (non-zero exit).
3. Spot check: one live GET of Verda's instance-types page (the one panel page under the 250 KB
   cap), parsed with the keeper's Verda parser and compared with the file's last Verda reading.
   **Logged, not enforced**: Verda reprices most days, and a failed fetch (timeout, DNS/TLS, page over
   the cap) is logged as "spot check unavailable" without stopping the run.
4. `evidence_hash = sha256(file bytes)`; one report per GPU through the forwarder to
   `embr::on_report` (3 writes per run). A day that did not price (action CARRY) is not written.

So CRE adds an independent recomputation and a live spot check on top of the keeper, and the posted
`evidence_hash` is the hash of the same file anyone can download to redo the median. The standby
keeper (`posters[0]`, the reader) waits until 01:30 UTC, then posts the same values with `post_fix`
or carries with `carry_fix` if the CRE write did not land.

## 5. Limits that shape embr (CLI `cre workflow limits export`, enforced by simulate)

| Limit | Value | embr impact |
|---|---|---|
| HTTP response | 250 KB (Confidential HTTP 500 KB) | Verda `api.verda.com/v1/instance-types` = 197,724 bytes (79%). Close to the cap: one page per cloud, keep an eye on growth |
| HTTP calls per run | 15 | fine |
| Solana report size | **265 bytes**, counted on raw_report = 145 + payload (observed: 197 bytes for 1 value, 313 for 30 values rejected) | payload <= 120 bytes. Target FixReport (with `held_mask`) = 50 + 4n bytes, so 16 values fit (259 bytes, max 17). **One GPU per report** |
| Chain writes per run | 10 | 3 GPUs = 3 writes per run, fine |
| Solana compute | 300,000 CU default; workflow sets `computeLimit` (must be > 0 in simulate) | prototype used 31,207 |
| Execution timeout | 5 min | fine |
| Fastest cron | 30 s | fine |
| Log line | 1 KB | fine |

## 6. Toolchain facts (verified)

- CRE CLI 1.35.0 supports Solana (`cre generate-bindings solana`, Solana write in simulate).
- **CLI 1.35.0 + `@chainlink/cre-sdk` 1.24.0 does not run**: the template's `^1.22.0` resolves to
  1.24.0 and every workflow (even hello world) fails with `no workflow triggers found` (engine log:
  `subscribe result is nil`). **Pin `@chainlink/cre-sdk` to exactly `1.22.0`** (released with CLI
  1.35). `cre update` would move to 1.42.0; not needed, and if we update we must bump the SDK too.
- `CRE_ETH_PRIVATE_KEY` must be set even for Solana-only (any key; we use a throwaway at
  `~/.config/embr/keys/cre-sim-eth.hex`). `CRE_SOLANA_PRIVATE_KEY` = 64-byte base58 keypair, funded.
- Deploy Access is not enabled for org s0nderlabs, so only simulate. Simulate runs the trigger once
  and exits; the cron `schedule` in config is ignored by simulate.
- Generated bindings contain an emdash in a header comment; `bun run bindings` strips it.
- cargo-build-sbf: building with a different platform-tools version uninstalls the other version's
  rustup toolchain link (`info: uninstalling toolchain 1.89.0-sbpf-solana-v1.54`). Parallel lanes
  building at the same moment can fail with `could not execute process .../rustc (never executed)`;
  retry fixes it.

## 7. Commands

One-time setup (from `apps/cre/embr-fix`):

```bash
bun install                  # cre-sdk pinned to 1.22.0
bun scripts/make-env.ts      # writes ../.env (0600) from the sim keys, prints no secrets
bun run bindings             # contracts/solana/src/idl/embr.json -> generated Embr.ts (emdash stripped)
bun scripts/make-config.ts   # config.staging.json (mock forwarder) from ops/addresses.devnet.json
bun test && npx tsc --noEmit -p .
```

The roles on embr's `Config` (`cre_forwarder` = forwarder_authority, `cre_transmitter`,
`cre_workflow_owner`, `cre_workflow_name`) are written by `set_roles` in `ops/bootstrap.ts`, not by a
CRE script. On the mock forwarder the transmitter pin must stay set (section 4.3).

Run once (from `apps/cre`):

```bash
cre workflow simulate embr-fix --target staging-settings --non-interactive --trigger-index 0              # dry run, no tx
cre workflow simulate embr-fix --target staging-settings --non-interactive --trigger-index 0 --broadcast  # real devnet tx
cd embr-fix && bun scripts/read-fix.ts --gpu H100
```

Daily (simulate-only world): run the broadcast command from a scheduler once per real day, after the
reader publishes (00:30 UTC) and before the standby deadline (01:30 UTC): **00:45 UTC** (07:45 WIB),
the same as `schedule` (`0 45 0 * * *`) in the config, which simulate itself ignores. Crontab on the
keeper host; simulate was only run here with the CLI logged in (`cre login`), whether a fresh host
needs the login was not checked:

```
45 0 * * * cd /path/embr/apps/cre && cre workflow simulate embr-fix --target staging-settings --non-interactive --trigger-index 0 --broadcast >> /var/log/embr-cre.log 2>&1 || <alert>
```

A refused GPU or a write that does not land (tx not SUCCESS, receiver REVERTED, or any error
message) throws `fix run failed: ...` after the other GPUs were tried, so `cre workflow simulate`
exits non-zero. Wire the cron line to alert on that, not only to append to the log.

The workflow posts day `today - 1` (`dayOffset: -1`), matching post_fix's "day has ended" rule.

Proof on the demo clock (`dH100`): `bun scripts/proof-demo.ts` waits for the index's next day to
end, writes `config.proof.json` with `make-config.ts --proof dH100 --evidence-date <date> --day <N>`
(one target, recomputing the published H100 evidence of the same real date) and runs simulate with
`--target proof-settings --broadcast`. If the keeper's demo role posts first (DayNotNext, 6005) it
tries the next day.

If Deploy Access is granted later: `bun scripts/make-config.ts --forwarder prod` (writes
`config.production.json`, Keystone forwarder), `cre workflow deploy embr-fix --target
production-settings`, then `set_roles` with the Keystone forwarder_authority, the real workflow
owner/name from the first delivery, and transmitter pin = zero. Pause with `cre workflow pause
embr-fix`.

## 8. Cost on devnet (this lane)

Program rent 0.424 SOL (164,568 bytes; measured ~2,577 lamports per byte on devnet today, far below the
old 6,960), two config PDAs + one fix PDA ~0.004 SOL, transmitter funded with 0.05 SOL, 5,000
lamports per report. Program and accounts are left in place so the run can be repeated; close the
program with `solana program close 8DqKWo8ihN85eKCWXMK9M3evbWS1yoohTRy33oPXs3G5 -u devnet -k <admin>`
to recover ~0.42 SOL; embr::on_report is live (section 1.1), so the prototype is no longer needed.

## 9. Files

- `prototypes/cre-receiver/` own Cargo workspace + Anchor.toml. `programs/cre-receiver/src/lib.rs`
  (receiver), `tests/test_forwarder.rs` (11 LiteSVM tests through the real mock forwarder binary),
  `scripts/fetch-fixtures.sh` (dumps that binary into `target/fixtures`, not committed). The tests
  need `target/fixtures/mock_forwarder.so` and `target/deploy/cre_receiver.so` (`anchor build`);
  if either is missing they FAIL with a pointer instead of passing silently. `EMBR_SKIP_LITESVM=1`
  skips them on purpose.
- `apps/cre/` CRE project: `project.yaml`, `.env.example`, `README.md`, and the `embr-fix/`
  workflow: `main.ts` (cron handler), `verify.ts` (pure recomputation, no CRE imports) +
  `verify.test.ts` (parity with `@embr/sources`: canonical bytes, panels, synthetic and archived
  evidence, tampering refused), `workflow.yaml` (staging, proof, production targets),
  `config.staging.json` (mock), `config.proof.json` (demo-clock proof), `config.production.json`
  (Keystone), `contracts/solana/` embr IDL + generated bindings, and `scripts/`: `make-env.ts`,
  `make-config.ts`, `proof-demo.ts`, `read-fix.ts`, `common.ts`.
