# @embr/reader

The hourly cloud reader, the daily fix job and the standby poster for embr's GPU-hour index
(H100, H200, B200). Method: [docs/METHOD.md](../../docs/METHOD.md). The formula and parsers are
`@embr/sources`; this package only schedules, stores, publishes and posts.

## What it does

| When (UTC) | What |
|---|---|
| every hour, random minute 1..30 | GET every cloud page once (6 GETs in parallel), parse, append one line per cloud to `days/<YYYY-MM-DD>.jsonl` (sha256 of the page, parser version, per-GPU result; never the page body), write `heartbeat.json` and, when `EMBR_LIVE_STATE` is set, today's provisional values (`{"H100": {"provisional": "4550000", "readsSoFar": 5, "clouds": 6}, ...}`: median over the panel of each cloud's mean of today's OK reads so far, read by the live API). A late (re)start reads at once instead of skipping the hour. |
| 00:30 | for day D-1, per GPU: `computeDay` with the carry state after D-2 (stored in `carry/<GPU>/<day>.json`, rolled forward from D-8 if missing), `buildEvidence`, publish `/evidence/<D-1>/<GPU>.json` to files.embr.s0nderlabs.com (write-once; read back and hash-checked) |
| 00:30 to 01:30 | standby poster (`posters[0]`, `~/.config/embr/keys/poster-standby.json`): poll `gpu_index.next_day`; once the CRE run (00:45) has posted, done. At 01:30, if the day is still missing, `post_fix(day, values, held_mask, evidence_hash)`, or `carry_fix(day)` when the day did not price (fewer than 3 FRESH clouds). Missing earlier days are filled first, oldest first. |

Everything it did for a day is in `daily/<day>.json` (published / on-chain writer / signature).

## Commands

```bash
bun src/main.ts run                                   # the daemon (systemd: deploy/embr-reader.service)
bun src/main.ts hour                                  # one hourly pass now
bun src/main.ts daily --day 2026-12-06 [--no-publish] [--no-post] [--no-wait] [--gpus H100]
bun src/main.ts backfill --day 2026-12-06             # import that day (and the 7 before) from the Mac logger archive, then daily
bun src/main.ts import-archive --from 2026-12-05 --to 2026-12-06
bun src/main.ts seed-import --from 2026-10-01 --to 2026-11-19 [--publish]   # history into the store (+ seeded evidence)
bun src/main.ts publish-dir --dir <dir> --seed-check  # upload evidence files written by packages/sources/scripts/seed.ts --evidence <dir>
bun src/main.ts publish-method                        # PUT /method.json (its sha256 is the method_hash)
bun src/main.ts status
bun src/main.ts live                                  # today's provisional values (writes EMBR_LIVE_STATE when set)
bun scripts/standby-smoke.ts --gpu H100              # devnet: SIMULATES post_fix for the next day (never sent); expects DayNotEnded (6006)
```

On the box (`ops/deploy/deploy.sh` with `SERVICES=reader`, env `ops/deploy/env/embr-reader.env.template`)
the Mac logger archive is shipped hourly by `ops/standby/archive-sync.sh` to `/var/lib/embr/archive`
(`EMBR_ARCHIVE_A`), so an hour the box missed is filled from the Mac's read. Runbook:
[ops/standby/README.md](../../ops/standby/README.md).

The archive is read through `@embr/sources` (`EMBR_ARCHIVE_A`, default `~/.agate-index-logger/data`,
raw pages under `raw/`).

## Environment

| Var | Default |
|---|---|
| `EMBR_DATA_DIR` | `/var/lib/embr/readings` |
| `EMBR_RPC_URL` | Helius devnet with the key from Keychain `embr.helius-api-key`, else public devnet |
| `EMBR_FILES_BASE` | `https://files.embr.s0nderlabs.com` |
| `EMBR_FILES_TOKEN` | Keychain `embr.files-put-token` (on a Linux host: set it from a root-only env file) |
| `EMBR_POSTER_KEY` | `~/.config/embr/keys/poster-standby.json` |
| `EMBR_ADDRESSES` | `ops/addresses.devnet.json` (GpuIndex addresses; else the PDA `["gpu", ascii id]`) |
| `EMBR_FIRST_DAY` | `2026-12-06` (the daemon never runs a daily job for an earlier day) |
| `EMBR_LIVE_STATE` | unset (box: `/var/lib/embr/reader/live.json`, the API's `EMBR_READER_STATE`) |
| `EMBR_DAILY_AT_MIN` / `EMBR_STANDBY_AT_MIN` | `30` / `90` (minutes after 00:00 UTC) |

No secret is ever logged; RPC URLs are logged with the query string redacted.

## Tests

`bun test`: scheduler math, standby decisions, hourly pass against a fake fetch, daily-from-stored-lines
parity with `@embr/sources` (synthetic days and real archived days), and publish idempotency against
the real embr-files Worker handler served locally (stored, unchanged, conflict, unauthorized).
