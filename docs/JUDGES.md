# embr for judges

Everything here runs on Solana **devnet** with **tUSD**, the embr test dollar. Links to every
transaction: [TX-LINKS.md](TX-LINKS.md). How the parts connect: [ARCHITECTURE.md](ARCHITECTURE.md).

## The 3-minute path

1. **Sign and trade (about 1 minute).** Open https://smoke.embr.s0nderlabs.com on desktop or phone.
   Connect Phantom, Solflare or email (Privy). Press *Get test dollars* (10,000 tUSD and 0.02
   devnet SOL from our faucet), then *Lock 1 GPU-hour*: it previews the price first, then sends
   one transaction that buys 1 Long on Phoenix and opens a daily position (`stream_out`). Every
   step shows its explorer link.
2. **Watch it pay (10 minutes later, or skip).** The demo month runs 10-minute days. After the next
   demo fix, press *Collect* (`claim`): the payout is the clamped price of the days that passed.
   You can also leave it; our keeper cranks `claim_many` for everyone after each fix.
3. **See the market state (30 seconds).** https://api.embr.s0nderlabs.com/v1/series shows the demo
   month: floor, cap, days applied `k` of `n`, the Long's fair value and its hard bounds (`cone`),
   and the Phoenix best bid and ask. https://api.embr.s0nderlabs.com/v1/stats counts wallets,
   positions and tUSD paid out (our own addresses excluded).
4. **Check a daily price yourself (1 minute).** The evidence file and the on-chain hash must match:

   ```bash
   # in apps/cre/embr-fix: reads the latest posted day of GpuIndex dH100 from devnet
   bun scripts/read-fix.ts --gpu dH100 --latest
   # hash the file printed as evidenceUrl
   curl -s <evidenceUrl> | shasum -a 256
   ```

   The `shasum` output equals the printed `evidenceHash`. `--latest` always reads the newest fix,
   so the check works whenever you run it (the on-chain ring keeps 96 days, about 16 hours on the
   600-second demo clock). A demo day replays a real seed day, so `evidenceUrl` is that real day's
   file, found by matching the hash. Real `H100` / `H200` / `B200` days (one per UTC day from
   2026-12-06, the first posted on 2026-12-07 around 00:45 UTC) stay in the ring for 96 days and
   become the main example once posted: use `--gpu H100`. The file lists every hourly reading
   (page address, sha256 of the page bytes, parsed price), each cloud's day price and the median;
   [METHOD.md](METHOD.md) says how to redo it.
5. **Open three transactions on Solana Explorer.**
   - The daily price written by our Chainlink CRE workflow through the forwarder into
     `on_report`: [wy8ZLT...chPC](https://explorer.solana.com/tx/wy8ZLTmUqaqESSuuy3FPqmapFnPRga57nKnVEL6h28pjaFgzGeebCUquY4xEMtqDxbxhaTz4SjbcnRauxX8chPC?cluster=devnet)
   - A sentence trade, Phoenix buy + `stream_out` in one transaction:
     [SpLfwG...a7dE](https://explorer.solana.com/tx/SpLfwGnU3vsDKd8VPDYKRQa1tPGfdEqYisonLDnp5jJVbGDUkisCq9gaAqiM8bog2M5PdfFA1X21PQyPQaga7dE?cluster=devnet)
   - Daily pay to several positions in one transaction (`claim_many`):
     [jGvY2c...odSb](https://explorer.solana.com/tx/jGvY2cBmgjvmp39YoieZ4cgkVwTPMMyBffZFabPYJbZHN8csj2ZCD1DH7EE3fqptKRMXHS3PU5EKm3iGkVModSb?cluster=devnet)

The full app is at https://embr.s0nderlabs.com; it is built in a separate session and may show a
placeholder page until it lands. The sign check page above uses the same client library and the
same live API.

## What is real and what is demo

| | Status |
|---|---|
| embr program, tUSD mint, Long and Short tokens, Phoenix markets, faucet, daily pay | Real, on devnet. Test dollars only |
| Daily H100 / H200 / B200 index | Real. The first real day, **2026-12-06 (UTC)**, was posted by the Chainlink CRE workflow at 00:45 to 00:52 UTC on Dec 7: H100 $4.55 (6 sources), H200 $5.40 (5), B200 $8.50 (5), each FULL, evidence hash on-chain, and recomputed from the evidence to the same value by `ops/daily/check.ts`. A new day posts every day after it ends (standby poster at 01:30 UTC if CRE fails). See [TX-LINKS.md](TX-LINKS.md#start-here) |
| January 2027 series for H100 / H200 / B200 | Real. Listed on Dec 7 after the first real fix, each with its own Long and Short Phoenix markets, open to everyone (see below). The band is marked SEEDED because the index starts on Dec 6, after the usual anchor days: floor half and cap twice the first price (H100 $2.25 to $9.10, H200 $2.70 to $10.80, B200 $4.25 to $17.00). Status `upcoming` until Jan 1 |
| Demo month `dH100` (October 2026) | **Demo, labelled.** A separate index with 600-second days carrying real dates from 2026-10-01. It replays H100 prices that were re-read from pages archived every hour in Oct and Nov 2026 and recomputed with the same method, so a full month of daily pay fits in about 5 hours. Token names say `dH100`; the API marks it `demo: true` |
| Price history before launch | Oct 1 to Nov 19 2026 is "seeded" (archived pages, same method), shown for context, never posted on-chain as real days. No data for Nov 20 to Dec 4 |
| Chainlink CRE | Real workflow code, run with the CRE CLI `simulate --broadcast` and Chainlink's **mock forwarder** on devnet (Deploy Access is not enabled for our org). Not a live DON |
| Program trades through Phoenix (`execute_intent`, `agent_trade`, `approve_trade`) | Real on devnet: each has landed as one transaction with a Phoenix swap (see the Phoenix section of [TX-LINKS.md](TX-LINKS.md)), including an `agent_trade` from an agent paired in the web app and an above-cap request the owner approved there |
| Market maker | Our keeper quotes every month (two levels of 50 GPU-hours a side). The January markets and new demo months are handed to Phoenix's Seat Manager at creation, so any wallet can claim a seat and post its own limit orders (the web app's Pro ticket does this); older demo markets stay keeper-only |

## Failure-mode tests

`programs/embr/tests/test_failures.rs` (LiteSVM, the real program binary, real Phoenix and mock
forwarder binaries) checks that each guard refuses:

| Test | What it proves |
|---|---|
| `initialize_by_someone_other_than_the_upgrade_authority_is_refused` | nobody can front-run setup |
| `admin_instructions_refuse_a_stranger` | admin-only instructions are admin-only |
| `a_fix_for_a_day_that_has_not_ended_is_refused` | no fix for a day still in progress |
| `a_fix_must_be_for_the_next_day` | no skipped or rewritten days |
| `a_stranger_cannot_post_a_fix` | only the registered posters can `post_fix` |
| `carry_waits_for_the_grace_period_then_anyone_may_carry` | a missed day can be carried by anyone, but only after the grace period |
| `fix_values_must_be_on_tick_in_range_and_at_most_sixteen` | value shape checks |
| `a_held_mask_cannot_mark_values_that_were_not_sent` | status cannot be inflated with phantom HELD values |
| `on_report_through_a_fake_forwarder_is_refused` | CRE reports only through the configured forwarder |
| `on_report_from_another_workflow_is_refused` | workflow owner and name are checked |
| `on_report_needs_the_pinned_transmitter` | the transmitter pin is enforced |
| `only_the_current_or_next_month_can_be_listed` | listing window |
| `listing_without_the_band_anchors_is_refused` | no band without its anchor days |
| `amounts_must_be_whole_lots` | lot sizes |
| `claiming_twice_pays_once` | no double pay |
| `claim_many_skips_a_bad_payee_and_still_pays_the_rest` | one bad account cannot block everyone's pay |
| `settle_before_the_month_is_final_is_refused` | settle only after the last day |
| `a_final_month_refuses_every_trade_path_after_sync` | no trading into a finished month |
| `ring_overrun_forces_lost_days_to_the_last_applied_value` | the 96-day ring cannot be gamed |
| `an_intent_fires_only_on_a_later_fix_that_meets_it` | triggers use a fix posted after the intent |
| `an_expired_intent_cannot_fire_and_refunds_in_full` | expiry refunds every cent |
| `a_look_alike_phoenix_market_is_refused` | no fake order book |
| `an_agent_is_held_to_its_cap_daily_count_budget_and_end_time` | agent caps hold on-chain |
| `an_approval_cannot_be_replayed` | an approval executes once |
| `the_faucet_enforces_cooldown_and_a_global_cap` | faucet limits |

## Tests

Counted from a full run on 2026-12-05 around 17:50 UTC (Dec 6 WIB), every suite green:

| Suite | Command | Tests |
|---|---|---|
| Program (LiteSVM) | `cargo test -p embr` | 48: failures 25, trading 10, skeleton 8, CRE 3, golden 2 |
| Math | `cargo test -p embr-math` | 14: properties 8, golden vectors 6 |
| Python reference model | `python3 -m unittest discover -s tools/model` | 9 |
| `@embr/client` | `cd packages/client && bun test` | 84 (+5 skipped) |
| `@embr/learn` | `cd packages/learn && bun test` | 45 (+2 skipped) |
| `@embr/phoenix` | `cd packages/phoenix && bun test` | 18 |
| `@embr/sources` (readers, method, evidence) | `cd packages/sources && bun test` | 93 |
| API | `cd apps/api && bun test` | 74 |
| Agent MCP server | `cd apps/agent && bun test` | 70 |
| Keeper | `cd apps/keeper && bun test` | 37 |
| Reader | `cd apps/reader && bun test` | 27 |
| CRE workflow (recompute parity) | `cd apps/cre/embr-fix && bun test` | 9 |
| Evidence Worker | `cd ops/files-worker && bun test` | 10 |
| Alerts | `cd ops/alerts && bun test` | 3 |
| **Total** | | **541 passing** (62 Rust, 9 Python, 470 TypeScript), 7 skipped, 0 failing |

The golden vectors come from our own Python model (`tools/model`), and the same months are replayed
as real program transactions in LiteSVM (`test_golden.rs`) to the micro-dollar.

## Compute units

Measured in LiteSVM by `test_trading.rs` (whole embr instruction including the Phoenix CPI), and
on devnet for `on_report`:

| Instruction | CU |
|---|---|
| `execute_intent` (token delivery, 1 book level) | 61,489 |
| `execute_intent` (token delivery, 2 book levels) | 62,260 |
| `execute_intent` (daily position, sync 1 day) | 72,438 |
| `agent_trade` (token delivery) | 60,004 |
| `agent_trade` (daily position) | 65,718 |
| `approve_trade` (token delivery) | 63,024 |
| `approve_trade` (daily position) | 70,213 |
| `on_report` (devnet, CRE mock forwarder delivering a fix; whole tx 17,877) | 9,057 |

## Live numbers

From https://api.embr.s0nderlabs.com/v1/stats (our own addresses excluded) when this file was
written: 7 wallets, 4 open positions, $11.52 tUSD paid out, 9 fixes posted (as of 2026-12-05 17:47 UTC, demo month day 9 of 31). These grow as people use it; the endpoint is live.
