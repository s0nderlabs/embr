---
slug: program
title: Program and addresses
description: The two embr programs on Solana devnet, every live address, the 33 instructions by who calls them, the accounts, the events and the verified build.
group: For builders and agents
order: 17
type: reference
source: ops/addresses.devnet.json, programs/embr/src/lib.rs, programs/embr/src/constants.rs, programs/embr/src/state.rs, programs/embr/src/events.rs, programs/embr/src/instructions/, programs/embr-resolve/src/, ops/verify/check-deployed.sh
checked: 2026-12-08
---

# Program and addresses

embr runs as two Anchor programs on Solana devnet, and this page lists their ids, keys, accounts, instructions and events.

> [!NOTE]
> Devnet only. tUSD is a test dollar with no value. The programs have had no outside audit.

Most addresses here come from `ops/addresses.devnet.json`. The rest were derived or read from the chain and the live API. Values marked "devnet, read Dec 7 2026" were read from the chain or the live API that day.

## Programs

| Program | Id | What it does |
|---|---|---|
| embr | `embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj` ([explorer](https://explorer.solana.com/address/embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj?cluster=devnet)) | The daily GPU price, monthly series, daily pay, "If..." intents, agent allowances and the tUSD faucet |
| embr-resolve | `res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ` ([explorer](https://explorer.solana.com/address/res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ?cluster=devnet)) | Settles pm-AMM yes/no forecasts from embr's posted price ([FORECAST.md](../FORECAST.md)) |

Trades go to Phoenix Legacy, `PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY` ([explorer](https://explorer.solana.com/address/PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY?cluster=devnet)). Your trades and limit orders call Phoenix from your own wallet, not through the embr program. A daily lock adds embr's `stream_out` to the same transaction. embr calls Phoenix itself only for intents and agent trades, including approved ones.

## Keys

Values are from the chain (devnet, read Dec 7 2026). The keeper key holds two roles; every other row is a separate key.

| Role | Address | One fact |
|---|---|---|
| Upgrade authority | `2i9qLGHkQ1Bgvf4iNLwp5WkcbUmRqEo3o6TFr4Jex4Ek` ([explorer](https://explorer.solana.com/address/2i9qLGHkQ1Bgvf4iNLwp5WkcbUmRqEo3o6TFr4Jex4Ek?cluster=devnet)) | Can upgrade both programs; holds no role inside them |
| Admin | `Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6` ([explorer](https://explorer.solana.com/address/Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6?cluster=devnet)) | `Config.admin`: sets roles, registers GPUs, attaches markets; cannot upgrade |
| Keeper | `FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP` ([explorer](https://explorer.solana.com/address/FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP?cluster=devnet)) | A poster on all four price indexes and a faucet operator |
| Standby poster | `F3htFnFLvCNtZo2L6Xdg9uSQ79MmUVSNd7YrxvAjTQZi` ([explorer](https://explorer.solana.com/address/F3htFnFLvCNtZo2L6Xdg9uSQ79MmUVSNd7YrxvAjTQZi?cluster=devnet)) | A poster on all four price indexes |
| Faucet operator | `G5FTSGGzjiFeTRd7rSZ4paWs6B94Kx3J5p5dyMuVtLvZ` ([explorer](https://explorer.solana.com/address/G5FTSGGzjiFeTRd7rSZ4paWs6B94Kx3J5p5dyMuVtLvZ?cluster=devnet)) | Signs faucet drips |
| CRE transmitter | `AZJXHAixkBc24gtpNFmPBCiSSuBNXZ9g7ypi72gviZSe` ([explorer](https://explorer.solana.com/address/AZJXHAixkBc24gtpNFmPBCiSSuBNXZ9g7ypi72gviZSe?cluster=devnet)) | Must sign every transaction that carries an `on_report` |
| CRE forwarder authority | `8VW7mk8k2rLSyp9ZsEREA1SncAQQxRHjUhhddHK2rP5K` ([explorer](https://explorer.solana.com/address/8VW7mk8k2rLSyp9ZsEREA1SncAQQxRHjUhhddHK2rP5K?cluster=devnet)) | The only caller `on_report` accepts |

The forwarder authority is the PDA `["forwarder", forwarder_state, embr]` of Chainlink's mock forwarder program, `7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK`, with state `5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7`. The H100, H200 and B200 prices are written by a Chainlink CRE workflow run as `cre workflow simulate --broadcast` through that mock forwarder, or by a poster on standby. The CRE run is not a live Chainlink DON. The keeper posts the demo index with `post_fix`. The mock forwarder checks no signatures, so the transmitter pin is what keeps others out ([CRE.md](../CRE.md)).

## Program accounts

| Account | Address | What it holds |
|---|---|---|
| Config | `Djebt9a1G2CyV5X84GwUBBVuWxijEuiqJaoNKyMhf567` ([explorer](https://explorer.solana.com/address/Djebt9a1G2CyV5X84GwUBBVuWxijEuiqJaoNKyMhf567?cluster=devnet)) | Admin, roles, CRE pins, faucet settings |
| Exec | `DdYMA9ek8HoXWBpmSZgnUoGQY44E2x2VnUZ2QV4t5eXe` ([explorer](https://explorer.solana.com/address/DdYMA9ek8HoXWBpmSZgnUoGQY44E2x2VnUZ2QV4t5eXe?cluster=devnet)) | The program's trading authority for Phoenix calls |
| exec_usd | `486WW3mf6GUpD67rWvuJFhKdXkr7bmaHBwKDqFBrBNLT` ([explorer](https://explorer.solana.com/address/486WW3mf6GUpD67rWvuJFhKdXkr7bmaHBwKDqFBrBNLT?cluster=devnet)) | tUSD held for open intents and agent budgets |

## tUSD

| Item | Value |
|---|---|
| Mint | `7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC` ([explorer](https://explorer.solana.com/address/7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC?cluster=devnet)) |
| Metadata | `C9wPiUc3sm9T2JAVTbzwomgUkwiX6UpfKJBxs5fMKY6X` |
| Name, symbol | embr test dollar, tUSD |
| Decimals | 6 |
| Mint authority | The Config PDA (no freeze authority) |

## GPUs

Each GPU has one price index account. It keeps the last 96 days in a ring.

| GPU | Index account | Day length | Notes |
|---|---|---|---|
| H100 | `3BrNAtwJnHwzNV4Z2PARkqutjKEFBLnwJKtSFcFB7w6e` ([explorer](https://explorer.solana.com/address/3BrNAtwJnHwzNV4Z2PARkqutjKEFBLnwJKtSFcFB7w6e?cluster=devnet)) | 1 UTC day | Grace 6 hours |
| H200 | `5getkb5LJozZcoHrmLaCVzT458hX3JZyitKbKJRyq9ae` ([explorer](https://explorer.solana.com/address/5getkb5LJozZcoHrmLaCVzT458hX3JZyitKbKJRyq9ae?cluster=devnet)) | 1 UTC day | Grace 6 hours |
| B200 | `3yyeC6H3R5nhtJXh5fVXpLnktKc6gYR7vm5vYD9xZo8C` ([explorer](https://explorer.solana.com/address/3yyeC6H3R5nhtJXh5fVXpLnktKc6gYR7vm5vYD9xZo8C?cluster=devnet)) | 1 UTC day | Grace 6 hours |
| dH100 | `CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT` ([explorer](https://explorer.solana.com/address/CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT?cluster=devnet)) | 10 minutes | Demo index, replays past H100 days; grace 5 minutes |

The grace period is how long the posters have after a day ends. After it, anyone may carry the last price forward.

## Series and markets

A series is one GPU-month. Each has a Long mint, a Short mint, a tUSD vault and two Phoenix markets (Long/tUSD and Short/tUSD). Month ids count `year * 12 + (month - 1)`, so January 2027 is `24324`.

### H100 January 2027

| Item | Address |
|---|---|
| Series | `Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h` ([explorer](https://explorer.solana.com/address/Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h?cluster=devnet)) |
| Long mint | `Bkt61uAU5L3uebzPYQyVNybUJzQa1tRqEvUM7vaRT9Vv` |
| Short mint | `DwxAxW7sKS9Jd96H9TQGw69QdW2cZDfLUDMk1vHjAHu7` |
| Vault | `EzZbU6UhfY5orbkbKV3oUYxHycxzF7BDvuA9YpUsFnVb` |
| Long/tUSD market | `DS43RS8JDsooDpzxJ5gbHiUTDbGjWZmHtVYn466oZuJ7` ([explorer](https://explorer.solana.com/address/DS43RS8JDsooDpzxJ5gbHiUTDbGjWZmHtVYn466oZuJ7?cluster=devnet)) |
| Short/tUSD market | `DWU1eB4BRX1F6HEeY4D4YVcXQc23qfEgLM4EdXYSxTeT` ([explorer](https://explorer.solana.com/address/DWU1eB4BRX1F6HEeY4D4YVcXQc23qfEgLM4EdXYSxTeT?cluster=devnet)) |

### H200 January 2027

| Item | Address |
|---|---|
| Series | `4qqB7tbB75gYaYEYTER3z6ceANfqEkMu5wf6YP34QKy7` ([explorer](https://explorer.solana.com/address/4qqB7tbB75gYaYEYTER3z6ceANfqEkMu5wf6YP34QKy7?cluster=devnet)) |
| Long mint | `6ScTJjowyj1WT2tuTDFvvwy8PsbTNtd4sTpGhN5nd3dF` |
| Short mint | `7ocEYCsan4jaSmcMz4DsvEvXpFSfjgeA4xWuoVU1Cutn` |
| Vault | `8tTBhyJZcNwNys3bbDwnuswPvzQoKMbrC7dY9914wQdq` |
| Long/tUSD market | `DawUHFQ9FUvMXrVDkR7fVro2zYxdzCWwMftY1ToaZ9u9` ([explorer](https://explorer.solana.com/address/DawUHFQ9FUvMXrVDkR7fVro2zYxdzCWwMftY1ToaZ9u9?cluster=devnet)) |
| Short/tUSD market | `4Nw92uEMJNfe6Lg9AujUSdfSiPiTx5gADsE6MHZcmpZX` ([explorer](https://explorer.solana.com/address/4Nw92uEMJNfe6Lg9AujUSdfSiPiTx5gADsE6MHZcmpZX?cluster=devnet)) |

### B200 January 2027

| Item | Address |
|---|---|
| Series | `Bj8gb72sNiXktJAeAZudP3hAhwyp8rut1ezZ6o2vpZw9` ([explorer](https://explorer.solana.com/address/Bj8gb72sNiXktJAeAZudP3hAhwyp8rut1ezZ6o2vpZw9?cluster=devnet)) |
| Long mint | `4uT4msJ8mryZk2fR5cz9JaRv875E3icj8sc5eT8Yq24t` |
| Short mint | `9wfA4grA55VqNo7X1xDtRZjzyvtCKpCpjpxoz8nwj4BV` |
| Vault | `DruPL1Ggv2jXoNgU2QooBTy8faW7twknnw1HVDcAjziJ` |
| Long/tUSD market | `9H5PKaBNt6hGNhhct8j2CQ65FPQ9a6Z26Cckh5SWNTiT` ([explorer](https://explorer.solana.com/address/9H5PKaBNt6hGNhhct8j2CQ65FPQ9a6Z26Cckh5SWNTiT?cluster=devnet)) |
| Short/tUSD market | `G6ZXUV4zFojAhvcir2yWx4MfaCyBtde5VzwR767xK1VM` ([explorer](https://explorer.solana.com/address/G6ZXUV4zFojAhvcir2yWx4MfaCyBtde5VzwR767xK1VM?cluster=devnet)) |

The six January markets are open books. Their authority sits with Phoenix's Seat Manager, `PSMxQbAoDWDbvd9ezQJgARyq6R9L5kJAasaLDVcZwf1`, so any wallet can claim a seat and post limit orders ([Back a view or trade in Pro](06-pro.md#the-one-time-seat)).

### Demo months

The demo index runs 10-minute days, so a demo month lasts about five hours. The keeper lists the next demo month as the calendar moves, so the current one changes through the day. Ask the API for it:

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/series?gpu=dH100" | jq '.[] | select(.status=="active") | {label, address, markets}'
```

```json
{
  "label": "dH100 July 2027",
  "address": "CXs9WFofbTHHxFXdkNqUvepo6NbrXdtpMEuDzUmoUNxg",
  "markets": {
    "long": "Eq3YUGU9pyH3toTP8EoQ7R3csR3ZcQUDX1xLcHm5KRFj",
    "short": "9sVXPvdc1UpypcAZRvtpz9Qy3ygo6xawMSNJ8TnNN9WV"
  }
}
```

That output is devnet, read Dec 7 2026. The first demo series, October 2026, is `GaHhsGg4umnDJqAonKMrPTwLZswtKeRh7X8EgxMhFQae`.

## Instructions

The embr program has 33 instructions. They are grouped below by who may call them.

| Who calls | Instructions | Notes |
|---|---|---|
| Upgrade authority (once) | `initialize` | Creates Config, Exec and exec_usd; only the upgrade authority of that moment may call it, and it becomes the admin |
| Admin | `set_roles`, `set_faucet_params`, `register_gpu`, `set_posters`, `set_markets`, `mint_float` | `set_markets` checks each Phoenix market's mints before storing it |
| A poster of that GPU | `post_fix` | Writes one finished day: the median of 1 to 16 cloud values |
| CRE forwarder authority | `on_report` | Same logic as `post_fix`, flagged CRE; needs the transmitter's signature |
| Anyone | `carry_fix`, `list_series`, `sync`, `claim`, `claim_many`, `execute_intent`, `expire_intent`, `close_approval` | `carry_fix`: after the grace period, or by a poster once the day ends. `list_series`: this month or next (a demo index may list an older month still in its ring). `claim`: pays the stored payee. `expire_intent`, `close_approval`: after expiry. |
| A token holder or owner | `mint_pair`, `redeem_pair`, `stream_out`, `set_payout`, `unstream`, `settle`, `create_intent`, `cancel_intent`, `create_allowance`, `update_allowance`, `approve_trade`, `revoke_allowance` | Each acts on the signer's own tokens, positions, intents or allowances |
| An agent | `agent_trade`, `request_approval` | `agent_trade` stays inside the owner's budget, per-trade cap, trades per day and end time. `request_approval` asks the owner for a trade above the cap. Tokens or the position go to the owner |
| A rent payer | `reclaim_position_rent` | Closed positions only |
| A faucet operator | `faucet` | Per-wallet cooldown and a global cap |

embr-resolve has 2 instructions. `link` is signed by a pm-AMM bet vault's authority, before any stake. `resolve` is open to anyone once embr has posted the day.

Arguments, account lists and every check are in [DESIGN.md](../DESIGN.md) section 5.

## Accounts and seeds

All PDAs below belong to the embr program unless the row says embr-resolve. Numbers in seeds are little-endian.

| Account | Seeds | One per |
|---|---|---|
| Config | `["config"]` | program |
| GpuIndex | `["gpu", gpu_id]` (8 bytes, zero padded, for example `H100`) | GPU |
| Series | `["series", gpu_index, month u32]` | GPU-month |
| Series vault | `["vault", series]` | series |
| Position | `["pos", series, owner, nonce u64]` | daily-paid lock |
| Exec | `["exec"]` | program |
| exec_usd | `["exec_usd"]` | program |
| Exec scratch | `["exec_tok", mint]` | Long or Short mint |
| Intent | `["intent", owner, nonce u64]` | "If..." order |
| AgentAllowance | `["agent", owner, agent]` | owner and agent pair |
| Approval | `["approval", allowance, nonce u64]` | above-cap trade waiting for the owner |
| FaucetUser | `["drip", recipient]` | faucet wallet |
| Resolver (embr-resolve) | `["pm_resolver"]`, `Hn1GnQLDtkzyrf9xXSNqrvGPhJXaTwjEmK7gbv1AeD2d` | program |
| Link (embr-resolve) | `["link", bet_vault]` | forecast |

Units: tUSD, Long and Short all have 6 decimals. Index values are micro-dollars per GPU-hour, on a $0.01 tick, between $0.10 and $1,000. Trade prices use the same units and tick.

## Events

The embr program emits 26 events.

| Area | Events |
|---|---|
| Price | `FixPosted`, `CreReportReceived`, `FixCarried` |
| Series | `SeriesListed`, `MarketsSet`, `FixApplied`, `PairMinted`, `PairRedeemed`, `SettledTokens` |
| Daily pay | `PositionOpened`, `Claimed`, `PositionClosed`, `Unstreamed` |
| Intents | `IntentCreated`, `IntentExecuted`, `IntentCancelled`, `IntentExpired` |
| Agents | `AllowanceCreated`, `AllowanceUpdated`, `AgentTrade`, `ApprovalRequested`, `ApprovalExecuted`, `ApprovalClosed`, `AllowanceRevoked` |
| Faucet | `FaucetDripped`, `FaucetParamsSet` |

embr-resolve emits `ForecastLinked` and `ForecastResolved`. Field lists are in [DESIGN.md](../DESIGN.md) section 6.

## Compute units

Measured in LiteSVM by `programs/embr/tests/test_trading.rs` (the whole embr instruction, Phoenix CPI included) on Dec 5 2026, and on devnet for `on_report`:

| Instruction | Compute units |
|---|---|
| `execute_intent` (token delivery, 1 book level) | 61,489 |
| `execute_intent` (token delivery, 2 book levels) | 62,260 |
| `execute_intent` (daily position, sync 1 day) | 72,438 |
| `agent_trade` (token delivery) | 60,004 |
| `agent_trade` (daily position) | 65,718 |
| `approve_trade` (token delivery) | 63,024 |
| `approve_trade` (daily position) | 70,213 |
| `on_report` (devnet, CRE mock forwarder delivering a fix; whole tx 17,877) | 9,057 |

## Verified build

The embr program on devnet is the verified build of commit `2f53fcd`. Its executable hash is `d97b0eba002c2f61ba1481c2caf3914149aa177eb1684b29c640e2b78e6b00f9`. The build ran in the pinned Solana Foundation image with `solana-verify` ([ops/verify/README.md](../../ops/verify/README.md)).

The script `ops/verify/check-deployed.sh` dumps the deployed program, strips trailing zero bytes and hashes it the way `solana-verify get-program-hash` does. The command and its output are in [Check the deployed program](14-claims.md#check-the-deployed-program).

## Learn more

- [Architecture](18-architecture.md)
- [API](16-api.md)
- [Claims you can check](14-claims.md)
