# apps/cre: embr's Chainlink CRE workflow

`embr-fix` posts embr's daily GPU-hour fix on Solana devnet through Chainlink CRE
(`cre workflow simulate --broadcast`, mock forwarder; Deploy Access is not enabled for the org).
Background, byte layouts and limits: [docs/CRE.md](../../docs/CRE.md). SDK pinned to
`@chainlink/cre-sdk` **1.22.0** (CLI 1.35.0).

## What one run does (production path)

For each target GPU (H100, H200, B200; day = yesterday UTC):

1. GET `https://files.embr.s0nderlabs.com/evidence/<day>/<GPU>.json` (published by `apps/reader` at
   00:30 UTC) and the previous day's file.
2. Recompute with the method code itself (`verify.ts` runs `computeDay` from
   `packages/sources/src/formula.ts`, bundled into the WASM): the per-hour selection, each cloud's
   OK count, day value, FRESH/HELD/OUT and miss count, then values, held_mask, n, fresh, held,
   median, status and action must all equal the file. HELD values are proven against the previous
   day's file. The file must be canonical JSON, carry the index method hash, and its bytes must
   hash to the Worker's stored `x-embr-sha256`. Any mismatch refuses that GPU and fails the run.
3. Spot check: one live GET of Verda's instance-types page (197 KB, under the 250 KB cap), parsed
   with the keeper's Verda parser and compared with the file's last Verda reading. Logged, not
   enforced (Verda reprices most days between 06:00 and 09:00 UTC).
4. `evidence_hash = sha256(file bytes)`; report `{gpu_id, day, values, held_mask, evidence_hash}`
   through the forwarder into `embr::on_report` (accounts: forwarder_state, forwarder_authority,
   config, gpu_index (w), instructions sysvar). A day that did not price (action CARRY) is not
   written; the standby keeper carries it at 01:30 UTC.

## Commands (from `apps/cre/embr-fix`)

```bash
bun install                 # cre-sdk pinned to 1.22.0
bun scripts/make-env.ts     # ../.env (0600) from the sim keys, prints no secrets
bun run bindings            # contracts/solana/src/idl/embr.json (= packages/client/idl/embr.json) -> generated Embr.ts
bun scripts/make-config.ts  # config.staging.json from ops/addresses.devnet.json
bun test && npx tsc --noEmit -p .
cd .. && cre workflow simulate embr-fix --target staging-settings --non-interactive --trigger-index 0 --broadcast
cd embr-fix && bun scripts/read-fix.ts --gpu H100
```

Daily on the keeper host (after the reader publishes at 00:30 UTC, before the standby deadline
01:30 UTC); alert on a non-zero exit:

```
45 0 * * * cd /path/embr/apps/cre && cre workflow simulate embr-fix --target staging-settings --non-interactive --trigger-index 0 --broadcast >> /var/log/embr-cre.log 2>&1 || <alert>
```

Proof on the demo clock (`dH100`, 600 s days with real dates; recomputes the published evidence of
the same real date): `bun scripts/proof-demo.ts` (or `make-config.ts --proof dH100
--evidence-date <date>` and the `proof-settings` target).

## Files

- `embr-fix/main.ts` workflow, `verify.ts` pure recomputation, `verify.test.ts` parity with
  `@embr/sources` (canonical bytes, panels, synthetic and real archived evidence, the live
  published file, tampering refused).
- `embr-fix/contracts/solana/src/idl/embr.json` + `ts/generated/` CRE bindings of the embr IDL.
- `embr-fix/scripts/` host-side helpers: env, config, read-back, demo proof.
