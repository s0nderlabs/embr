---
slug: claims
title: Claims you can check
description: Thirty-one claims about embr's price, money, trades and agents, each with the file and line that enforces it, plus the tests that pin most of them.
group: For judges
order: 14
type: reference
source: programs/embr/src/instructions/index.rs, programs/embr/src/instructions/series.rs, programs/embr/src/instructions/trading.rs, programs/embr/src/instructions/admin.rs, crates/embr-math/src/series.rs, crates/embr-math/src/fix.rs, packages/client/src/actions.ts, apps/cre/embr-fix/main.ts, apps/agent/src/tools.ts
checked: 2026-12-08
---

# Claims you can check

Each claim below points at the line of code that enforces it, at commit `75e5a48`.

> [!NOTE]
> Devnet only. Every amount is test dollars (tUSD), not real money. There is no audit.

Paths are from the repository root. "Line" is where the check starts; "Note" names the error or a second line to read.

## The price

| Claim | File | Line | Note |
|---|---|---|---|
| Only the configured Chainlink CRE forwarder can deliver a price report | `programs/embr/src/instructions/index.rs` | 124 | `NotForwarder`; it must also be the forwarder program's own PDA, :159 |
| The mock forwarder checks no signatures, so a pinned transmitter key must sign too | `programs/embr/src/instructions/index.rs` | 165 | `WrongTransmitter` at :145; the workflow owner must match, :175 |
| On the standby path, only a listed poster can write a day | `programs/embr/src/instructions/index.rs` | 76 | `NotPoster`; only the admin sets posters, `admin.rs` :233 |
| The program computes the day's median from the posted values itself, rounded to the cent | `programs/embr/src/instructions/index.rs` | 31 | median in `crates/embr-math/src/fix.rs` :23 |
| Each posted value must sit on the $0.01 tick, between $0.10 and $1,000, at most 16 per day | `crates/embr-math/src/fix.rs` | 60 | `BadValueCount`, `ValueOffTick` :64, `ValueOutOfRange` :67 |
| The evidence hash is stored on chain with the day's price | `programs/embr/src/instructions/index.rs` | 42 | also in the `FixPosted` event, :50 |
| The evidence hash is the sha256 of the exact bytes of that day's evidence file | `packages/sources/src/evidence.ts` | 66 | files at https://files.embr.s0nderlabs.com |
| Before it writes, the CRE workflow recomputes the day from the file's hourly readings | `apps/cre/embr-fix/main.ts` | 94 | served bytes must match the stored sha256, :96 |
| The inputs are posted cloud list prices from six clouds | `packages/sources/src/clouds.ts` | 21 | Verda, Nebius, Lambda, CoreWeave, Civo, Hyperstack; H200 uses five, `apps/cre/embr-fix/verify.ts` :21 |
| A missed day repeats the last price; after the grace period anyone may write it | `programs/embr/src/instructions/index.rs` | 217 | `GraceNotOver`; the value is `last_value`, :219 |

## The market and money safety

| Claim | File | Line | Note |
|---|---|---|---|
| Making a pair costs the cap, and the money goes into the month's vault | `programs/embr/src/instructions/series.rs` | 198 | transfer :201, Long and Short minted :204 |
| A Long and a Short together pay the cap, never more | `crates/embr-math/src/series.rs` | 157 | Long gets the month's average, Short the cap minus it; each rounds down, so a pair can land 1 micro-dollar short |
| Nothing settles before the month is final | `programs/embr/src/instructions/series.rs` | 541 | `MonthNotFinal`; final means every day applied, `crates/embr-math/src/series.rs` :96 |
| The floor is half the anchor mean, down to $0.05; the cap is twice it, up to $0.05 | `crates/embr-math/src/series.rs` | 17 | each day clamped, `crates/embr-math/src/series.rs` :110; set once at listing, `programs/embr/src/instructions/series.rs` :119 |
| Daily pay sends what is owed minus what was paid, so a second claim pays nothing more | `programs/embr/src/instructions/series.rs` | 330 | `owed` at :329 |
| Closing a lock early hands back what it was paid and returns its tokens | `programs/embr/src/instructions/series.rs` | 498 | tokens re-minted :500; **Sell back** then sells them in the same transaction, `packages/client/src/actions.ts` :367 |

## Intents and Phoenix

| Claim | File | Line | Note |
|---|---|---|---|
| "If..." rules, agent trades and approvals all buy through one Phoenix Swap CPI | `programs/embr/src/instructions/trading.rs` | 188 | an immediate-or-cancel bid that must fill in full, :71 |
| What a trade spent and received is measured from balances, not taken from Phoenix's word | `programs/embr/src/instructions/trading.rs` | 205 | `FillIncomplete` :207, `PriceAboveMax` :208 |
| A trade can use only the month's own market for that side | `programs/embr/src/instructions/trading.rs` | 164 | mints, lots and tick checked in `programs/embr/src/util.rs` :293 |
| Once a month is final, every trade path the program runs refuses it | `programs/embr/src/instructions/trading.rs` | 159 | `MonthFinal`, checked after the month is caught up to today; new "If..." rules at :370 |
| An "If..." rule fires only on a later, real price, never on a repeated day | `programs/embr/src/instructions/trading.rs` | 590 | `FixTooOld`; trigger at :591; unspent money refunded, :608 |
| **Pro** limit orders are Phoenix orders from your own wallet, on books opened through the Seat Manager | `packages/client/src/actions.ts` | 944 | seat claimed on the first order :962; post-only unless your price already meets the book, then it takes and rests (client :952, app `apps/web/src/chip/SignSheet.tsx` :161); cancel also withdraws, :999 |

## Agents

| Claim | File | Line | Note |
|---|---|---|---|
| An agent's budget leaves your wallet into escrow when you pair it | `programs/embr/src/instructions/trading.rs` | 680 | the agent cannot withdraw it |
| The program enforces the agent's end time, trades per day, cap per trade and budget | `programs/embr/src/instructions/trading.rs` | 862 | `TradesPerDayExceeded` :864, `CapExceeded` :865, `EscrowShort` :866 |
| What an agent buys goes to your wallet, never to the agent | `programs/embr/src/instructions/trading.rs` | 800 | `token::authority = owner`; the owner is pinned by the allowance, :783 |
| Above its limits an agent can only ask; the trade runs only with your signature | `programs/embr/src/instructions/trading.rs` | 979 | `has_one = owner`; skips cap and count but not the budget, :1050; runs once, closed at :989 |
| Revoking an agent returns the whole remaining budget | `programs/embr/src/instructions/trading.rs` | 1129 | |
| The MCP server answers an above-limit trade with `needs_approval` and an approve link | `apps/agent/src/tools.ts` | 555 | link at :559; decision order in `apps/agent/src/rules.ts` :84 |

## Operations

| Claim | File | Line | Note |
|---|---|---|---|
| Only the program's upgrade authority could initialize it | `programs/embr/src/instructions/admin.rs` | 28 | `NotUpgradeAuthority` |
| CRE settings fail closed: a forwarder needs a workflow owner, plus a transmitter unless it is Chainlink's Keystone forwarder | `programs/embr/src/instructions/admin.rs` | 119 | admin only, :103 |
| The daily price run is `cre workflow simulate --broadcast` through the mock forwarder | `ops/launchd/embr-cre-daily.sh` | 34 | not a live Chainlink DON; a day it cannot price goes to the standby poster, `apps/cre/embr-fix/main.ts` :183 |

## Run the tests that pin them

The program tests run in LiteSVM with the real Phoenix and CRE mock forwarder binaries. Fetch both from devnet first.

```bash
programs/embr/tests/fixtures/fetch-phoenix.sh
prototypes/cre-receiver/scripts/fetch-fixtures.sh
anchor build
cargo test -p embr
cargo test -p embr-math
```

Abridged output, one line per test file:

```text
test result: ok. 3 passed; 0 failed     (test_cre)
test result: ok. 25 passed; 0 failed    (test_failures)
test result: ok. 2 passed; 0 failed     (test_golden)
test result: ok. 9 passed; 0 failed     (test_skeleton)
test result: ok. 11 passed; 0 failed    (test_trading)
test result: ok. 8 passed; 0 failed     (embr-math props)
test result: ok. 6 passed; 0 failed     (embr-math vectors)
```

Counts as read Dec 7 2026. Without the mock forwarder file, the CRE tests print `SKIP` and pass.

The TypeScript suites run with bun. The CRE workflow has its own lockfile.

```bash
bun install
for d in packages/client packages/phoenix packages/sources apps/api apps/agent; do (cd "$d" && bun test); done
cd apps/cre/embr-fix && bun install && bun test
```

Where each claim is pinned:

| Claim | Test | File |
|---|---|---|
| Forwarder, transmitter and workflow checks | `on_report_through_a_fake_forwarder_is_refused`, `on_report_needs_the_pinned_transmitter`, `on_report_from_another_workflow_is_refused` | `programs/embr/tests/test_failures.rs` |
| CRE settings fail closed | `cre_config_fails_closed` | `programs/embr/tests/test_cre.rs` |
| Only a poster writes a day | `a_stranger_cannot_post_a_fix` | `programs/embr/tests/test_failures.rs` |
| Value checks | `fix_values_must_be_on_tick_in_range_and_at_most_sixteen` | `programs/embr/tests/test_failures.rs` |
| Carrying a missed day | `carry_waits_for_the_grace_period_then_anyone_may_carry` | `programs/embr/tests/test_failures.rs` |
| Evidence hash | "evidence_hash = sha256 of the exact canonical bytes; text is ASCII without whitespace" | `packages/sources/test/evidence.test.ts` |
| CRE recompute | "refuses tampering" | `apps/cre/embr-fix/verify.test.ts` |
| A pair pays the cap | `settle_pair_equals_redeem_within_dust`, `owed_is_monotone_and_never_exceeds_the_pair` | `crates/embr-math/tests/props.rs` |
| Nothing settles early | `settle_before_the_month_is_final_is_refused` | `programs/embr/tests/test_failures.rs` |
| A second claim pays nothing more | `claiming_twice_pays_once` | `programs/embr/tests/test_failures.rs` |
| Finished months refuse trades | `a_final_month_refuses_every_trade_path_after_sync` | `programs/embr/tests/test_failures.rs` |
| Look-alike markets | `a_look_alike_phoenix_market_is_refused` | `programs/embr/tests/test_failures.rs` |
| "If..." rules skip repeated days | `intent_never_fires_on_a_carried_day` | `programs/embr/tests/test_trading.rs` |
| Agent limits | `an_agent_is_held_to_its_cap_daily_count_budget_and_end_time` | `programs/embr/tests/test_failures.rs` |
| Approvals | `approval_above_cap_executed_by_owner`, `an_approval_cannot_be_replayed` | `programs/embr/tests/test_trading.rs`, `programs/embr/tests/test_failures.rs` |
| MCP approve link | "above the cap: request_approval with an approval-space nonce and the approve link" | `apps/agent/test/tools.test.ts` |
| Limit orders seen in real devnet transactions (take then rest, cancel plus withdraw) | "take and rest: the order, what came in at once and what left the wallet", "cancel (+ withdraw in the same tx) gives the escrow back" | `apps/api/test/orders.test.ts` |

### Every guard the program tests

Each test in `programs/embr/tests/test_failures.rs` runs the real program binary in LiteSVM, with the real Phoenix and mock forwarder binaries, and checks that a guard refuses.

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

## Check the deployed program

Anyone can hash the program running on devnet the way `solana-verify` does.

```bash
EMBR_RPC_URL=https://api.devnet.solana.com ops/verify/check-deployed.sh d97b0eba002c2f61ba1481c2caf3914149aa177eb1684b29c640e2b78e6b00f9
```

```text
deployed program hash d97b0eba002c2f61ba1481c2caf3914149aa177eb1684b29c640e2b78e6b00f9
MATCH: devnet runs the verified build
```

Read Dec 7 2026. To rebuild a commit yourself, see `ops/verify/README.md`.

## Every transaction

[Transaction links](../TX-LINKS.md) lists devnet transactions of the program and its Phoenix markets, each with an Explorer link. [Program and addresses](17-program.md) lists every live address.

## Learn more

- [For judges](11-judges.md)
- [Program and addresses](17-program.md)
- [Risks and limits](10-risks-and-limits.md)
