# Phoenix in embr

How embr talks to Phoenix Legacy spot (program `PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY`): the market convention, exact byte layouts, the CPI recipe the embr program uses for intents and agents, compute units, rent and the tombstone procedure. Everything here was measured by running code (LiteSVM and devnet, Dec 5 2026), not read off docs.

Code that backs this file:

| Where | What |
|---|---|
| `packages/phoenix` (`@embr/phoenix`) | Hand-written TS encoders, PDA helpers, market + L2 book decoder, user swap builder. Zero runtime deps (own base58, SHA-256 and ed25519 point test), works in Bun and the browser. 18 tests, byte for byte against the `phoenix-v1` 0.2.4 builders and against a real devnet market account. |
| `prototypes/phoenix-cpi` | Throwaway Anchor 1.2.2 program (own workspace) that CPIs Phoenix `Swap` with a PDA trader. 5 LiteSVM tests on the real Phoenix binary dumped from devnet. |
| `prototypes/phoenix-cpi/oracle` | Test oracle only: prints instructions built by the official `phoenix-v1` crate into `packages/phoenix/test/fixtures/oracle.json`. Never a dependency of anything. |
| `prototypes/phoenix-cpi/scripts/devnet.ts` | The devnet run (fresh market, CPI buy and sell, user swap, tombstone), built only with `@embr/phoenix`. Result: `prototypes/phoenix-cpi/devnet-run.json`. |

## 1. Answers

1. **Can an Anchor 1.2.2 program CPI Phoenix `Swap` with a PDA as the trader, PDA-owned token accounts, no seat?** Yes. Proven in LiteSVM (real `phoenix.so`) and on devnet. `Swap` (tag 0) never reads a seat: Phoenix only checks that the trader signed (the PDA signs through `invoke_signed`) and that the base and quote token accounts are owned (token owner field) by the trader. Takers are not registered on the market (trader index `u32::MAX`), so no seat, no eviction, nothing to clean up per trader.
2. **Accounts and bytes**: section 4 and 5. Full fill = `min_base_lots_to_fill = num_base_lots`. If fewer lots fill, Phoenix voids the order and fails the instruction (`Custom(15)` = `NewOrderError`, log `IOC order failed to meet minimum fill requirements`), so the whole transaction reverts. No partial state ever lands.
3. **Compute units**: about 36.6k CU for the whole embr-side instruction (Phoenix itself about 21k). Section 7.
4. **Fill measured from balance deltas**: yes, `reload()` both PDA token accounts after the CPI. Devnet buy: base +4_000_000, quote -18_400_000, equal to the return data the program emitted.
5. **IOC sell**: same path with `side = 1` (Ask), limit = the lowest acceptable price. Devnet sell: base -2_000_000, quote +9_000_000.

## 2. Market convention (DESIGN.md section 8)

| Parameter | Value | Meaning |
|---|---|---|
| bids / asks / seats | 512 / 512 / 128 | account size 84_944 bytes |
| `num_quote_lots_per_quote_unit` | 1_000_000 | quote lot = 1 atom of tUSD (6 dp) |
| `num_base_lots_per_base_unit` | 100 | base lot = 10_000 atoms = 0.01 token = `TRADE_LOT` |
| `tick_size_in_quote_lots_per_base_unit` | 10_000 | tick = $0.01 per token = `TICK` |
| `taker_fee_bps` | 0 | fee collector = market creator |
| `raw_base_units_per_base_unit` | None (1) | |

Unit conversions (exact, no rounding anywhere for embr values):

- `num_base_lots = q / 10_000` (q in base atoms, must be a multiple of `TRADE_LOT`)
- `price_in_ticks = price_micro / 10_000` (price on `TICK`)
- level price in micro-dollars = `price_in_ticks * tick_size_in_quote_atoms_per_base_unit` (header field, = 10_000)
- quote atoms for a fill of `lots` at `ticks` = `ticks * lots * 100` = `price_micro * q / 1_000_000` exactly. So the intent escrow `ceil(max_price * q / U)` is exact and never short.

## 3. Account layouts

### Market account = `MarketHeader` (576 bytes) + `FIFOMarket`

Header, little endian, `repr(C)`:

| Offset | Field | Type |
|---|---|---|
| 0 | discriminant (= 8_167_313_896_524_341_111) | u64 |
| 8 | status (0 Uninitialized, 1 Active, 2 PostOnly, 3 Paused, 4 Closed, 5 Tombstoned) | u64 |
| 16 / 24 / 32 | bids_size / asks_size / num_seats | u64 |
| 40 / 44 | base decimals / base vault bump | u32 / u32 |
| 48 | base mint | Pubkey |
| 80 | base vault | Pubkey |
| 112 | base lot size (base atoms per lot) | u64 |
| 120 / 124 | quote decimals / quote vault bump | u32 / u32 |
| 128 | quote mint | Pubkey |
| 160 | quote vault | Pubkey |
| 192 | quote lot size (quote atoms per lot) | u64 |
| 200 | tick size in quote atoms per base unit | u64 |
| 208 | authority | Pubkey |
| 240 | fee recipient | Pubkey |
| 272 | market sequence number | u64 |
| 280 | successor | Pubkey |
| 312 | raw base units per base unit | u32 |
| 316..576 | padding | |

`FIFOMarket` at 576: `[u64; 32]` padding (256), then at 832: `base_lots_per_base_unit`, `tick_size_in_quote_lots_per_base_unit`, `order_sequence_number`, `taker_fee_bps`, `collected_quote_lot_fees`, `unclaimed_quote_lot_fees` (6 x u64), then three sokoban red-black trees at 880: bids, asks, traders.

Each tree: `root u32`, `[u32; 3]` pad, allocator `{ size u64, bump_index u32, free_list_head u32 }` (32 bytes total), then `capacity` nodes. Node index i (1-based, 0 = null) lives at `tree + 32 + (i - 1) * node_size`. Node = registers `[u32; 4]` (left, right, parent, color) + key + value.

| Tree | Key | Value | Node size |
|---|---|---|---|
| bids, asks | `price_in_ticks u64, order_sequence_number u64` | `trader_index u64, num_base_lots u64, last_valid_slot u64, last_valid_unix_timestamp u64` | 64 |
| traders | trader Pubkey | `quote_lots_locked, quote_lots_free, base_lots_locked, base_lots_free` (u64 each) + `[u64; 8]` pad | 144 |

Size = 880 + (32 + 512 x 64) x 2 + 32 + 128 x 144 = 84_944. An in-order walk (left, node, right) yields best price first on both sides (bids are keyed with inverted sequence numbers and compare descending). Orders past their `last_valid_*` stay in the tree until Phoenix touches them: the decoder can drop them given a slot or unix time.

Seat account (PDA `["seat", market, trader]`, 128 bytes): discriminant u64 (2_002_603_505_298_356_104), market, trader, approval_status u64 (0 NotApproved, 1 Approved, 2 Retired), `[u64; 6]` pad.

### PDAs (program Phoenix)

| PDA | Seeds |
|---|---|
| base / quote vault (token account, authority itself) | `["vault", market, mint]` |
| seat | `["seat", market, trader]` |
| log authority `7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR` | `["log"]` |

## 4. Instructions (tag = first data byte)

Every market instruction starts with the same three accounts: `[0] Phoenix program (ro)`, `[1] log authority (ro)`, `[2] market (w)`. "Trader template" below = `trader (signer), base_account (w), quote_account (w), base_vault (w), quote_vault (w), token_program (ro)`; Phoenix checks the two trader token accounts by mint and token owner only, any address works (ATA or PDA).

| Ix | Tag | Accounts after the first three | Data after the tag |
|---|---|---|---|
| Swap | 0 | trader template (9 accounts total) | `OrderPacket::ImmediateOrCancel` |
| PlaceLimitOrder | 2 | trader (s), seat (ro), then base..token as in the template (10 total) | `OrderPacket::PostOnly` or `::Limit` |
| CancelAllOrders | 6 | trader template | none |
| WithdrawFunds | 12 | trader template | `quote_lots Option<u64>, base_lots Option<u64>` (None, None = all) |
| PlaceMultiplePostOnlyOrders | 16 | as PlaceLimitOrder (seat required) | `MultipleOrderPacket` |
| InitializeMarket | 100 | creator (w, s), base mint, quote mint, base vault (w), quote vault (w), system program, token program | `InitializeParams` |
| ChangeMarketStatus | 103 | authority (w, s), optional receiver (w) for Tombstoned lamports | status u8 |
| ChangeSeatStatus | 104 | authority (s), seat (w) | status u8 |
| RequestSeatAuthorized | 105 | authority (s), payer (w, s), trader (ro), seat (w), system program | none |
| EvictSeat | 106 | authority (s), trader (ro), seat (ro), trader base acct (w), trader quote acct (w), base vault (w), quote vault (w), token program | none |

Borsh layouts (enums are one u8 variant index; `Option` is `0` or `1` + value):

- `InitializeParams`: bids_size u64, asks_size u64, num_seats u64, num_quote_lots_per_quote_unit u64, **tick_size_in_quote_lots_per_base_unit u64, num_base_lots_per_base_unit u64** (this order, the builder takes them in the opposite order), taker_fee_bps u16, fee_collector Pubkey, raw_base_units_per_base_unit Option<u32>. 84 bytes with the tag for embr.
- `ImmediateOrCancel` (variant 2): side u8 (0 Bid, 1 Ask), price_in_ticks Option<u64>, num_base_lots u64, num_quote_lots u64, min_base_lots_to_fill u64, min_quote_lots_to_fill u64, self_trade_behavior u8 (0 Abort, 1 CancelProvide, 2 DecrementTake), match_limit Option<u64>, client_order_id u128, use_only_deposited_funds bool (must be false for Swap), last_valid_slot Option<u64>, last_valid_unix_timestamp_in_seconds Option<u64>.
- `PostOnly` (variant 0): side, price_in_ticks u64, num_base_lots u64, client_order_id u128, reject_post_only bool, use_only_deposited_funds bool, last_valid_slot Option<u64>, last_valid_unix_ts Option<u64>, fail_silently_on_insufficient_funds bool.
- `Limit` (variant 1): side, price_in_ticks u64, num_base_lots u64, self_trade_behavior u8, match_limit Option<u64>, client_order_id u128, use_only_deposited_funds bool, last_valid_slot, last_valid_unix_ts, fail_silently bool.
- `MultipleOrderPacket`: bids Vec (u32 len + items), asks Vec, client_order_id Option<u128>, failed_multiple_limit_order_behavior u8 (0 FailOnInsufficientFundsAndAmendOnCross, 1 FailOnInsufficientFundsAndFailOnCross, 2 SkipOnInsufficient...AmendOnCross, 3 SkipOnInsufficient...FailOnCross). Item = `CondensedOrder { price_in_ticks u64, size_in_base_lots u64, last_valid_slot Option<u64>, last_valid_unix_ts Option<u64> }`.

### The embr IOC (65 bytes): buy 4 tokens (400 lots) at no more than $4.65 (465 ticks), full fill

```
00                          Swap
02                          ImmediateOrCancel
00                          side Bid (01 = Ask)
01 d101000000000000         price_in_ticks Some(465)
9001000000000000            num_base_lots 400
0000000000000000            num_quote_lots 0
9001000000000000            min_base_lots_to_fill 400  (= full fill)
0000000000000000            min_quote_lots_to_fill 0
00                          self trade Abort
00                          match_limit None
00000000000000000000000000000000  client_order_id 0
00                          use_only_deposited_funds false
00                          last_valid_slot None
00                          last_valid_unix_timestamp None
```

## 5. CPI recipe for the embr program (`execute_intent`, `agent_trade`, `approve_trade`)

Accounts the embr instruction must carry for one trade: Phoenix program, log authority, market (w), `exec` PDA, `exec_tok` for the side mint (w), `exec_usd` (w), base vault (w), quote vault (w), token program. 9 accounts, all fixed per series side, so a lookup table per market keeps the transaction small.

Written fresh for embr. The prototype `prototypes/phoenix-cpi/src/lib.rs` runs this CPI and fill measurement, but it is NOT a safe entry point on its own: it has no caller authorization and accepts any Phoenix market whose header matches the accounts passed in. The production instruction must add every check in "Production requirements" below.

```rust
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::{AccountMeta, Instruction}, program::invoke_signed};

pub const PHOENIX_ID: Pubkey = pubkey!("PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");
pub const PHOENIX_LOG_AUTHORITY: Pubkey = pubkey!("7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR");
pub const MARKET_DISCRIMINANT: u64 = 8_167_313_896_524_341_111;

/// Phoenix Swap with an IOC that must fill in full.
pub fn ioc_swap_data(side: u8, price_in_ticks: u64, num_base_lots: u64) -> Vec<u8> {
    let mut d = Vec::with_capacity(65);
    d.extend_from_slice(&[0, 2, side, 1]);                   // Swap, IOC, side, price Some
    d.extend_from_slice(&price_in_ticks.to_le_bytes());
    d.extend_from_slice(&num_base_lots.to_le_bytes());       // num_base_lots
    d.extend_from_slice(&0u64.to_le_bytes());                // num_quote_lots
    d.extend_from_slice(&num_base_lots.to_le_bytes());       // min_base_lots_to_fill
    d.extend_from_slice(&0u64.to_le_bytes());                // min_quote_lots_to_fill
    d.extend_from_slice(&[0, 0]);                            // self trade Abort, match_limit None
    d.extend_from_slice(&0u128.to_le_bytes());               // client_order_id
    d.extend_from_slice(&[0, 0, 0]);                         // wallet funds, no expiry
    d
}

/// In the handler. q is base atoms (multiple of TRADE_LOT), max_price in micro-dollars (on TICK).
let num_base_lots = q / TRADE_LOT;                 // TRADE_LOT = 10_000 = one Phoenix base lot
let price_in_ticks = max_price as u64 / TICK;      // TICK = 10_000; buy: worst price, sell: lowest price
let base_before = ctx.accounts.exec_tok.amount;
let usd_before = ctx.accounts.exec_usd.amount;
let ix = Instruction {
    program_id: PHOENIX_ID,
    accounts: vec![
        AccountMeta::new_readonly(PHOENIX_ID, false),
        AccountMeta::new_readonly(PHOENIX_LOG_AUTHORITY, false),
        AccountMeta::new(ctx.accounts.market.key(), false),
        AccountMeta::new_readonly(ctx.accounts.exec.key(), true),   // trader = Exec PDA, signs via seeds
        AccountMeta::new(ctx.accounts.exec_tok.key(), false),       // base account, token owner = exec
        AccountMeta::new(ctx.accounts.exec_usd.key(), false),       // quote account, token owner = exec
        AccountMeta::new(ctx.accounts.base_vault.key(), false),
        AccountMeta::new(ctx.accounts.quote_vault.key(), false),
        AccountMeta::new_readonly(ctx.accounts.token_program.key(), false),
    ],
    data: ioc_swap_data(SIDE_BID, price_in_ticks, num_base_lots),
};
invoke_signed(&ix, &[/* the same 9 AccountInfos */], &[&[b"exec", &[ctx.bumps.exec]]])?;
ctx.accounts.exec_tok.reload()?;
ctx.accounts.exec_usd.reload()?;
let received = ctx.accounts.exec_tok.amount.checked_sub(base_before).ok_or(EmbrError::FillIncomplete)?;
let spent = usd_before.checked_sub(ctx.accounts.exec_usd.amount).ok_or(EmbrError::FillIncomplete)?;
require!(received == q, EmbrError::FillIncomplete);                          // defence in depth
require!(spent <= ceil_div(max_price as u128 * q as u128, U), EmbrError::PriceAboveMax);
// then deliver `received` (transfer to owner ATA, or burn from exec_tok + open the Position),
// refund intent.escrow - spent, close the Intent.
```

Checks the embr side should keep (all cheap, header offsets in section 3):

- `market` owner == `PHOENIX_ID`, discriminant at 0, status at 8 == 1 (Active), base mint at 48 == series long or short mint, quote mint at 128 == `config.usd_mint`, base vault at 80 and quote vault at 160 == the vault accounts passed in. `set_markets` stores the market; the trade path then only needs `market.key() == series.long_market / short_market` plus the vault equality checks.
- `exec_usd` holds every intent and agent escrow at once. The delta check above is what keeps one intent from spending another's escrow: never trust Phoenix's own accounting for embr's ledger.
- Self trade: the Exec PDA never rests orders, so `Abort` can only fire if a caller made Exec a maker. Keep the keeper's maker wallet separate from any taker wallet (a user who is also the maker would abort against itself).
- A failed fill is a failed transaction (`Custom(15)` from Phoenix). The crank simply retries later; nothing to unwind.

### Production requirements (MUST, not optional)

The prototype proves the CPI mechanics only. Anyone can call its `swap`: an attacker can create their own Phoenix market with the same base and quote mints, rest an ask at a huge price, and point `swap` at it, draining the shared `exec_usd` escrow into their maker balance (every header check passes because the vaults really belong to that market). The embr program's trade path (`execute_intent`, `agent_trade`, `approve_trade`) MUST therefore:

1. **Pin the market.** `market.key()` MUST equal the series' stored `long_market` for a Long trade or `short_market` for a Short trade (set by `set_markets`). Never accept a market only because its owner is Phoenix and its header matches the accounts.
2. **Pin the mints.** The market header's base mint (offset 48) MUST equal the series' mint for that side (long mint or short mint), and the quote mint (offset 128) MUST equal `config.usd_mint`. Base vault (80) and quote vault (160) MUST equal the vault accounts passed in, and `exec_tok` MUST be the PDA for that side mint.
3. **Spend escrow only for an authorization it enforces.** The CPI may only spend `exec_usd` (or `exec_tok`) for a live `Intent`, `AgentAllowance` or `Approval` account that authorizes this exact trade, and the handler MUST enforce that account's limits: side, series, size `q`, the `max_price` (buy) or `min_price` (sell) bound that becomes `price_in_ticks`, expiry, the allowance's remaining budget, and its signer or delegate. Spend at most that authorization's own escrow (the balance-delta check above), then debit or close it so it cannot be replayed.

None of these is in the prototype, which was a throwaway on a since-tombstoned devnet market and has been closed.

Anchor 1.2.2 notes from the prototype: `invoke_signed` lives at `anchor_lang::solana_program::program::invoke_signed`; `anchor-spl = "1.2.2"` with default features (it needs its `solana-v3` feature, the default; `default-features = false` breaks the build); `Account<TokenAccount>::reload()` works after the CPI; `seeds = [b"exec_tok", base_account.mint.as_ref()]` referencing the account's own mint field works. A plain `cargo build-sbf` builds SBPF v0, which devnet now rejects ("sbpf_version required by the executable which are not enabled"): use `cargo build-sbf --arch v3` (what `anchor build` produced for `programs/embr`, ELF e_flags 3).

## 6. The user's trade (client, no program involved)

`@embr/phoenix`:

```ts
import { decodeMarket, buildUserBuy, getAssociatedTokenAddress } from "@embr/phoenix";
const { header, market: fields, book } = decodeMarket(marketAccountData, { depth: Infinity, slot, unixTimestamp });
const { instruction, quoteBound } = buildUserBuy({ market, header, takerFeeBps: fields.takerFeeBps, trader: wallet, q: 4_000_000n, p: 4_650_000n });
// tx = [ATA idempotent create (base), ATA idempotent create (quote), instruction, stream_out if daily]
```

`buildUserBuy` rounds a buy limit down to a tick and a sell limit (`buildUserSell`) up, requires q on the base lot, sets full fill, and returns `quoteBound` (most tUSD that can leave the wallet, or least that arrives on a sell, taker fee included; pass `takerFeeBps` from the decoded market fields, 0 on embr markets). Instructions come back in the `@solana/kit` shape (`programAddress`, `accounts[{address, role}]`, `data`) with plain string addresses; `toLegacyKeys(ix)` gives web3.js v1 keys. `walkBook(book, header, "buy", q, limit)` previews the fill and cost from the decoded book, in whole base lots (an off-lot q never reports `full`). It only sees the decoded levels, so decode with enough depth for the size and pass the current `slot` / `unixTimestamp` so expired orders (which Phoenix skips when matching) are not counted. Prices are per Phoenix base unit = `10^decimals * raw_base_units_per_base_unit` (`baseUnitAtoms(header)`), which is 10^6 atoms on embr markets. For `GET /v1/book/:series`: `level.price` (micro-dollars) and `level.size` (base atoms) are bigints; stringify them.

## 7. Compute units (measured)

| Path | LiteSVM | Devnet |
|---|---|---|
| Prototype instruction, PDA IOC buy (1 level) | 36_626 | 38_130 ([tx](https://explorer.solana.com/tx/2pfJVEQB8hCTKZtxJSRH8DVgsKasKPXxejkGTeQZhbjCkKLwzq3fKutvMX7KhptVdnj4ZbBveSH6XTd6dkH5dhSV?cluster=devnet)) |
| Prototype instruction, PDA IOC buy walking 2 levels | 37_397 | |
| Prototype instruction, PDA IOC sell | 36_607 | 38_111 ([tx](https://explorer.solana.com/tx/2ctxsW3jckHHroZV2USkjTzhTJLJwiom1nvM293wbUhWcJjDeeFWudZsF8BPDgL7c2xPiU7wjLYAy1SZbti6TCjy?cluster=devnet)) |
| of which Phoenix Swap itself | about 21_000 | 21_020 / 21_004 |
| User-signed Swap (no program) | 21_016 | 21_020 ([tx](https://explorer.solana.com/tx/BjgjPPWnCuV2XHKfZBEeo4n3tHFmGrMFx4XUvYVR7jtdSZC2ZCLQgmyMuqHE3YjfmAXtgPmuY77HQU9FMZu1BLD?cluster=devnet)) |

About 15k CU is Anchor overhead in the prototype (three seed checks with `find_program_address`, two token account deserializations and reloads). Budget for `execute_intent` = this plus embr's own work (fix read, Position open or token delivery, escrow refund): a 200k default limit is ample; request ~120k with a compute budget instruction to be safe.

## 8. Rent and the tombstone procedure

| Account | Bytes | Devnet rent (measured Dec 5 2026) | Classic rent (6_960 lamports per byte-year x 2) | Recovered by tombstone? |
|---|---|---|---|---|
| Market (512/512/128) | 84_944 | 0.2190604 SOL | 0.592101120 SOL (LiteSVM default, the old Dec 5 market) | yes, all of it |
| Seat | 128 | 0.0006592 SOL | 0.00178 SOL | no (Phoenix never closes seats) |
| Base + quote vault (token accounts) | 165 each | 0.000754 SOL each | 0.00204 SOL each | no |

Devnet rent is currently about 2_575 lamports per byte (including the 128-byte overhead), so the same market is 0.219 SOL there. Always ask the RPC (`getMinimumBalanceForRentExemption(84_944)`) when creating the market account; never hard-code a rent figure.

Tombstone, in this order (each step verified in LiteSVM and on devnet):

1. Every maker: `CancelAllOrders` then `WithdrawFunds` (None, None). (The authority can also `ForceCancelOrders`, tag 107, once the market is Closed.)
2. Authority: `ChangeSeatStatus` to Retired (2) (or NotApproved), then `EvictSeat`. Evict requires a non-approved seat and no resting orders; it withdraws any leftover free funds to the trader's token accounts and removes the trader from the market. Takers (and the Exec PDA) are never registered, nothing to do for them.
3. Authority: `ChangeMarketStatus` Paused (3), Closed (4), Tombstoned (5), in one transaction. `Active -> Closed` is not a valid transition. Tombstoned requires an empty book, no uncollected fees and no registered traders; it moves all market lamports to the receiver (5th account) or to the authority, assigns the account to the system program and shrinks it to 0 bytes.

Devnet: across the whole tombstone (cancel + withdraw, retire + evict, then the status change) the authority gained 219_045_400 lamports = 219_060_400 market rent minus 15_000 lamports of fees for those three transactions (5_000 each). `devnet.ts` reads the balance before step 1, not before the final step.

## 9. Devnet run (Dec 5 2026, admin `Exbhf93o...`)

Market `EZEfD1aYWmFk24zbEiWVJjjipn8uGjZGCPAhg5nLtrvM` (now tombstoned), base mint `5vZ9wsPDrByuyW6MyzYZWLFxQwcwGKftVQqoxnKXE6fp`, quote mint `ADZKovCwHe9kJQ2zPg3t6WqYpV9pZ9FbBcZMbkb2SSgM`, prototype program `2xpwG6L7XQMa6EQ9uaS3NjfeWesoBCZHqYFQyh1R6M5k` (deployed `4HZg1mAM...`, then closed, 0.467 SOL reclaimed).

| Step | Signature |
|---|---|
| create mints | `5Fpd98YPvNdZgy8JrcNXj2duae8BgEUALYUhX5JDi3XidcVjh4bMYsqDiViAUpwt7VTVQvRhGGChB2uwEbkXLhjh` |
| init market | `3fT9EVTNzRnHcAq9Fut3jSgKN62UJ2YtdecqGnA5MjLHNiYq7RNUCSmSR27NFwND4GtNLh2gPJmy1pdZ2Rmh9HzR` |
| activate + maker seat | `3W29rxutYe2tMQkeChAQVhgcJmj9GymjpESCsLb4N7Gr5SSenshc1vUhqtRkZThHLzNnfYrLNREG7RoZotpmnsTu` |
| maker ATAs + mint | `4QZatzKY8Hk8SJLkFc8kYsrdKBvJALrXmSAnpiNeM94HECQADYq8sBPX9qFarHCYsubza5WuPSiVacbKrGN54jTV` |
| maker quotes (PlaceMultiplePostOnlyOrders) | `rzF2Xusj1tSQeakfcUL5nGgNWfwG3X22JuTnySL2MrU4QjfJqLMYx7YtcNUszZGNVE4rfas2hLYJdQTDiPqp9jD` |
| init exec accounts | `41NniqFGEh57cZETxfuMh4sdSUnnKomi6qKvvwe6LBNYWnm3coADpZF5NGjUpbGAMV2pBcSTbr13ycyA29HJe5AS` |
| CPI buy 4 @ <= $4.65 | `2pfJVEQB8hCTKZtxJSRH8DVgsKasKPXxejkGTeQZhbjCkKLwzq3fKutvMX7KhptVdnj4ZbBveSH6XTd6dkH5dhSV` |
| CPI sell 2 @ >= $4.40 | `2ctxsW3jckHHroZV2USkjTzhTJLJwiom1nvM293wbUhWcJjDeeFWudZsF8BPDgL7c2xPiU7wjLYAy1SZbti6TCjy` |
| user buy 1 @ <= $4.65 (buildUserBuy) | `BjgjPPWnCuV2XHKfZBEeo4n3tHFmGrMFx4XUvYVR7jtdSZC2ZCLQgmyMuqHE3YjfmAXtgPmuY77HQU9FMZu1BLD` |
| maker cancel all + withdraw | `Jyd8ATczpWaZYhSen6vNTnELRXiwNKFeFHjc9NcRmG9UHAr96i85RQw2FHaTTCfpibWbd2aRZvUJNGu5UfJv1Yg` |
| retire + evict seat | `4a8D8XTNDNe1qNMpaAuixM7PckFGmsfCmbMon3kWZp2s4oaa92zbg4QibMfS5EjMK8z5u8NMr7Q6WUMgyxMqv2LK` |
| Paused, Closed, Tombstoned | `3MaPBkrREP5Ae21TzkkpoGGpxSdpY8JQuVHQjpNuHBJxgnQw92B1nVLRufwpRkFSckeP7XsMjonuuzykaGzqHeBr` |

The decoder read the live book right after the quotes exactly as posted (bid 10 @ $4.50, asks 10 @ $4.60 and 5 @ $4.70). An oversize full-fill IOC (50 tokens) was simulated and failed with `Custom(15)` and the minimum-fill log. Net SOL for the whole run: about 0.03 (fees, mints, small token accounts, seat and vault rent; market and program rent recovered).

## 10. Gotchas found on the way

- The Associated Token program id is `ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL`. The oracle test caught a wrong id typed from memory: keep the byte-for-byte tests.
- `InitializeMarket` serializes tick size before base lots per unit even though the Rust builder takes them the other way round.
- `ChangeMarketStatus` marks the authority writable (it receives the lamports on Tombstoned).
- A new market starts `PostOnly`: switch it to Active before takers can cross.
- The public devnet RPC rate-limits hard (429, also on websockets). The devnet script sends, then polls `getSignatureStatuses`, never subscribes, and keeps its progress in a resumable state file.
- The Dec 5 proof market `EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V` (its account is the decoder fixture) is still live and holds 0.592 SOL of rent; it can be tombstoned with the same procedure (its maker is the admin and the taker also holds an approved seat, so both need step 2).
