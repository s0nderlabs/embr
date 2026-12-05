# Forecasts: pm-AMM bet vaults answered by embr's price

`embr-resolve` lets anyone open a yes/no forecast on pm-AMM such as **"Will dH100's posted price on 2026-10-12 be above $3.96?"** and have it settled by embr's daily GPU price, with no person choosing the answer. It is an oracle adapter between two programs that already exist:

- **embr** (`embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj`) posts one price per GPU per day (docs/METHOD.md).
- **pm-AMM** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, sparkfun-labs/pm-amm) runs the forecast: a bet vault where stakes set the odds and the pot becomes an AMM others can trade. pm-AMM ships no oracle: a bet vault is resolved by whichever key it names as `resolver`.

`embr-resolve` is that resolver. Program id **`res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ`** (devnet, deployed Dec 6 2026; IDL on chain).

## How it works

1. **Open the vault.** The creator calls pm-AMM `initialize_bet_vault` with `resolver` = our PDA `["pm_resolver"]` (derived from the `embr-resolve` program id, so it is the same on any cluster: `Hn1GnQLDtkzyrf9xXSNqrvGPhJXaTwjEmK7gbv1AeD2d`).
2. **Write the question: `link(day, strike, yes_if_above)`.** Signed by the vault's authority, **in the same transaction as step 1**. This is required, not a nicety: `link` refuses a vault that already holds a stake, so if the two are sent apart anyone can slip a dust `bet_commit` in between and the vault (whose resolver is our PDA) can then never be linked, only voided. It creates a `Link` account `["link", bet_vault]` holding the GPU index, the day, the strike (micro-dollars per GPU-hour) and the direction. One Link per vault, no update and no close, so the question can never change.
3. **Stake, launch, trade.** Plain pm-AMM: `bet_commit`, `launch_bet_vault`, `swap`.
4. **Answer: `resolve()`.** Anyone, once embr has posted that day. The program reads the day's record from embr's `GpuIndex` account, computes the outcome and signs pm-AMM's `resolve_bet_vault` as the PDA (`invoke_signed`). It emits `ForecastResolved` with the value, the record's status and its evidence hash.
5. **Pay out.** Plain pm-AMM: `settle_bet_vault`, `claim_bet`.

### The rule

- `yes_if_above = true`: **YES if the posted value is strictly above the strike.**
- `yes_if_above = false`: **YES if the posted value is strictly below the strike.**
- **Equal to the strike: NO, for both shapes.** embr's values are whole cents, so a strike on a whole cent can tie; a strike like $2.055 cannot.

The value is the day's record exactly as embr stored it: the median of the clouds' posted list prices for that UTC day (or that 600-second day on the demo index `dH100`). Every record counts, whatever its status: FULL, DEGRADED, DEMO, or CARRIED (no fresh quorum, so embr carried the previous day's price forward; anyone can trigger that after the index's grace period). The status is copied into the Link and the event so a reader can see it.

### Checks at `link` (so a forecast cannot be rigged or stranded)

| Check | Error |
|---|---|
| the signer is the vault's authority | `NotVaultAuthority` |
| the vault's resolver is our PDA | `ResolverNotOurs` |
| nobody has staked yet, not launched, not refunding | `VaultNotFresh` |
| the account is a real embr GpuIndex: owner = embr, size 5,608, discriminator, address = embr's `["gpu", gpu_id]` PDA | `NotGpuIndex` |
| the index has posted its first day (`has_first`): embr's `carry_fix` only runs after the first real post, so before it nobody could force the fix before the void opens | `IndexNotStarted` |
| the day is not posted yet (no forecasts on known answers) and not before the index starts | `DayAlreadyPosted`, `DayBeforeIndex` |
| strike within embr's range, $0.10 to $1,000 | `BadStrike` |
| the market stops trading no later than the end of the day it asks about | `MarketOutlivesDay` |
| pm-AMM's permissionless void (after `market_end + void_grace`) cannot open before the fix is due (day end + the index's grace) | `VoidGraceTooShort` |

### Checks at `resolve`

Not resolved before (`AlreadyResolved`; pm-AMM refuses a second resolution too), vault launched (`NotLaunched`), the market is the vault's market (`WrongMarket`), the index is the linked one, and the day is posted: its ring slot holds exactly that day (`NotPostedYet`). embr keeps 96 days in a ring; once the ring wraps over a day the answer is gone and `resolve` refuses (`FixOverwritten`) rather than guess. On the real indexes that is 96 days; on the demo index (600-second days) it is 16 hours. A forecast nobody resolves in time falls back to pm-AMM's own void, which refunds every staker.

## Live on devnet (demo run, Dec 6 2026)

Question: "Will dH100's posted price on 2026-11-09 be above $4.55?" (demo index, 10-minute days; $10 test dollars staked on each side).

1. Bet vault opened and linked to embr in one transaction: [2mPTr7tY...](https://explorer.solana.com/tx/2mPTr7tYNuYYr1UfsaBTNhH2JRvDkRWhQGZfyuqVtwreWwMQoTmQu1p5UgWUgWDG4Zd3DsXvMx54fDAu7fWFk4VJ?cluster=devnet)
2. Stakes: [YES](https://explorer.solana.com/tx/6aVfuNGV3WUCSwqjvYYyf4nxRX1zzoMjAwfoR9ePK8wQ1MYx49buS7Jhg6u98DVamZug7eXd4cAKNGMniBcdMo1?cluster=devnet), [NO](https://explorer.solana.com/tx/3FzAEjWwndeNshLpcrEM43Vxc9wphmGfMCdnMLmrunpPMbAaYHF8mutmbFH2heqvZ6XLvupj3xPnaXYkQBtFVGNJ?cluster=devnet); market launched: [tx](https://explorer.solana.com/tx/QkPVi4jWTGKSteLx3bEdPPpfJcnV1SSKaR6L9DGgMRNzrXw335hWtRh3R3uyxEQTYFUa7aWgdC2YtWTdAsFNKyZ?cluster=devnet)
3. embr posted that day at exactly $4.55, so by the equality rule the answer is NO.
4. Resolved by a brand-new random key (`HkYN8RZ1GPnizRPPxmo9DTXTJpq7SoL4vhBynYBemXv6`, funded with 0.001 SOL and nothing else): [resolve](https://explorer.solana.com/tx/5mVBoc66ENspGNKSWqXJSdXQDitxz9FRVBBcoUY6VPQN4PCxQg5oC7hE7jqvbmeTfQrX4M7kLqg4WFQeNybsxuZ3?cluster=devnet)
5. [Settled](https://explorer.solana.com/tx/3oDoYReinYmb6pBZVw4tEMJbmzoG1ukn5WAYqUj63q62puaMGbpXrKC9GF1X4HzwRFaKB4dcEe51TJrxS5EkoAZ3?cluster=devnet) and the NO bettor [claimed](https://explorer.solana.com/tx/Ma6JsAuwmYSnjyV8mGU8FZ3sNdeEkjdmWkYNDXdbqAHF2EJifyUBM1623rKWwiEA8PvU7JbY7bvMsG65X9ugGAG?cluster=devnet).

Accounts: [bet vault](https://explorer.solana.com/address/DZjt496beqf5KSv1QHoJn6oBXivkG8D2pgTPuaUMomaE?cluster=devnet), [link](https://explorer.solana.com/address/6fqLh3oE8AmHkeZfkjv7qVrcsCrsNuWwQTsjBq4J2zuY?cluster=devnet), [dH100 index](https://explorer.solana.com/address/CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT?cluster=devnet).

## Trust, honestly

- **What it removes:** the creator, embr's admin or anyone else choosing the winner. The outcome is computed on-chain from the stored record, and only this program can sign as the resolver PDA. A test shows the vault's own creator being refused by pm-AMM when trying to resolve.
- **What it does not remove:** trust in the index itself. Each day is posted by embr's Chainlink CRE workflow (run with the CRE CLI `simulate --broadcast` through Chainlink's mock forwarder on devnet, not a live DON) or by embr's standby keeper. Inputs are posted cloud list prices only, with a public evidence file per day whose sha256 is stored on-chain next to the price (docs/METHOD.md). So the answer is **trust-minimized and publicly checkable, not trustless.**
- **pm-AMM's own trust:** the production notes in pm-AMM's repo state single-key upgrade authority, centralized resolution for plain markets and no audit. If pm-AMM changed the `BetVault` layout or `resolve_bet_vault`, `embr-resolve` would stop working until rebuilt against the new IDL; it cannot be tricked into a different outcome by it (the outcome is computed here).
- **embr-resolve itself:** upgradeable by its deployer while on devnet; unaudited. Devnet only, test dollars only (tUSD, embr's own test token; pm-AMM's mUSDC also works). Never real USDC.

What a forecast is not: a claim that any AI lab's news moves a chip's price (embr's own study found no such link), or a first of its kind (Polymarket and Kalshi list compute markets). It is a small, honest way to ask "where will the posted price be?" and let the posted price answer.

## Bet vaults only, and why

The adapter supports pm-AMM **bet vaults** (Bet Vault v2). Plain binary markets (`initialize_market`) are not supported: their `authority` is both the resolver and the rent payer and the creator-fee recipient, and pm-AMM has no instruction to move authority. Supporting them would mean our PDA paying rent for every market (funded per call) and holding the 1% creator fees with no way out unless we wrote a sweep. A bet vault already gives the same AMM (the pot becomes its liquidity at the stake-implied odds), names its resolver as a plain field, and keeps creator fees with the vault. Groups (multi-outcome) are not supported either.

## Numbers (LiteSVM, Dec 6 2026, against the pm-AMM and Metaplex binaries dumped from devnet)

| | |
|---|---|
| program size | 164,528 bytes (`opt-level = "z"`; 175,928 at the workspace default). Deploy rent ~0.835 SOL, plus a buffer of the same size refunded after the deploy |
| `link` | 21,252 CU (Link account 339 bytes, rent 0.00237 SOL) |
| `resolve` | 34,456 CU in total, pm-AMM's `resolve_bet_vault` CPI included |
| pm-AMM `launch_bet_vault` | ~555,000 to 564,000 CU (set a CU limit, e.g. 800,000) |
| tests | `cargo test -p embr-resolve`: 12 integration tests + 1 unit test, all green |

The tests cover: YES above, NO above, both sides of a "below" question, equality NO both ways, a DEGRADED and a CARRIED record, refusal before the day is posted, refusal twice, refusal after the ring wraps, the creator refused by pm-AMM, every `link` refusal in the table above (an index that has never posted included), a second link of the same vault, wrong market, wrong index, an unlaunched vault, and a full payout (the YES staker gets the 20-dollar pot back to the last micro-dollar of pm-AMM rounding, the NO staker nothing). The embr `GpuIndex` bytes are built from embr's own type, so a layout change in embr fails the tests.

## Build, test, deploy, demo

```bash
# fixtures (gitignored): pm-AMM and Metaplex Token Metadata, dumped from devnet
programs/embr-resolve/tests/fixtures/fetch-fixtures.sh
# the program keypair lives outside the repo
cp ~/.config/embr/keys/embr-resolve-program.json target/deploy/embr_resolve-keypair.json
anchor build -p embr_resolve
cargo test -p embr-resolve
cd apps/forecast && bun test && bunx tsc -p tsconfig.json

# deploy (devnet, ~0.84 SOL kept + the same again for the buffer while deploying)
solana program deploy -u devnet target/deploy/embr_resolve.so \
  --program-id ~/.config/embr/keys/embr-resolve-program.json --max-len 164528

# demo: dry run prints the question and the cost; --go sends (creator defaults to the keeper key)
cd apps/forecast && bun run scripts/demo.ts
bun run scripts/demo.ts --go            # or --resume .state/demo-<id>.json --go
```

The demo opens one bet vault on the demo index `dH100`, "Will dH100's posted price on <day> be above $X?" (X defaults to the last posted value), links it, stakes 10 tUSD on each side (the creator YES, a fresh bettor NO), launches, waits for embr's fix of that day, has a brand-new random key with 0.001 SOL press `resolve`, then settles, lets the winner claim and returns the throwaway keys' SOL. Every step prints a Solana Explorer link. Expected cost: about 0.04 SOL of rent and fees from the creator.

## For other pm-AMM builders

Any pm-AMM bet vault can use embr's prices as its answer key, with no permission from us:

1. Create the vault with `resolver = Hn1GnQLDtkzyrf9xXSNqrvGPhJXaTwjEmK7gbv1AeD2d`.
2. In the same transaction (required: a stake slipped in between makes the vault unlinkable), call `link` on `res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ` with the GPU index (H100 `3BrNAtwJnHwzNV4Z2PARkqutjKEFBLnwJKtSFcFB7w6e`, H200 `5getkb5LJozZcoHrmLaCVzT458hX3JZyitKbKJRyq9ae`, B200 `3yyeC6H3R5nhtJXh5fVXpLnktKc6gYR7vm5vYD9xZo8C`, demo dH100 `CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT`), the day id (days since 1970-01-01 in UTC; the real indexes' first day is 20793 = 2026-12-06; `link` refuses an index until its first day is posted), the strike in micro-dollars and the direction. Close the market no later than the end of that day; give the vault a void grace of at least (day end + 6 hours on the real indexes) minus market end.
3. After the day is posted, anyone (your bot, a user, us) calls `resolve`.

`apps/forecast/src/forecast.ts` has dependency-light builders (`initBetVaultIx`, `linkIx`, `resolveIx`, `betCommitIx`, `launchBetVaultIx`, `settleBetVaultIx`, `claimBetIx`), the PDAs, and decoders for `Link`, `BetVault` and embr's `GpuIndex`, on `@solana/kit`. The IDL is `apps/forecast/idl/embr_resolve.json`. To pick near-the-money strikes, read the last record from the index (`decodeFix`); pm-AMM's issue #12 warns that liquidity deposits on pools far from 50% can exceed the compute limit.

Source: `programs/embr-resolve/` (written for embr; pm-AMM is used only through its published MIT IDL in `programs/embr-resolve/idls/pm_amm.json`).
