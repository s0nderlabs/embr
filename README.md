# embr

**Trade what AI runs on.**

embr lets anyone trade the daily price of AI compute on Solana: what one hour on an NVIDIA H100,
H200 or B200 costs at well-known clouds. You tap one sentence, like "Lock my January H100 cost at
$4.60 for 100 hours", and the program pays you every day. Devnet only, with test dollars (tUSD).

## For judges

| | |
|---|---|
| Try it | https://embr.s0nderlabs.com (log in with Google or email, or connect Phantom / Solflare; devnet test dollars from the in-app faucet) |
| Live API | https://api.embr.s0nderlabs.com/v1/config (also `/v1/series`, `/v1/index/dH100/today`, `/v1/stats`, `/health`) |
| Sign check | https://smoke.embr.s0nderlabs.com (connect Phantom, Solflare or email (Privy), get test dollars, lock 1 GPU-hour on the demo month, collect daily pay; every step shows its explorer link) |
| Program | [`embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj`](https://explorer.solana.com/address/embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj?cluster=devnet) on Solana devnet |
| Evidence files | https://files.embr.s0nderlabs.com/evidence/2026-10-09/H100.json (one file per GPU per day) |
| Every transaction | [docs/TX-LINKS.md](docs/TX-LINKS.md) (generated from devnet history) |
| 3-minute path | [docs/JUDGES.md](docs/JUDGES.md): what to click, what is real and what is demo, tests and numbers |
| How it fits together | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |

**Check a daily price yourself** (always the latest posted day, so it never points at a day the
96-slot ring has already overwritten):

```bash
# 1. read the latest fix of the demo index from devnet (run from apps/cre/embr-fix)
bun scripts/read-fix.ts --gpu dH100 --latest
#    prints day, date, value, status, evidenceHash and evidenceUrl
# 2. hash the public evidence file it names
curl -s <evidenceUrl> | shasum -a 256
```

The printed `evidenceHash` and the `shasum` output must be the same 64 hex characters. A demo day
(`dH100`, 600-second days) replays a real seed day, so its `evidenceUrl` is that real day's file
(for example `/evidence/2026-10-11/H100.json`, matched by hash). Real days for `H100`, `H200` and
`B200` (one per UTC day from 2026-12-06, the first posted on 2026-12-07 around 00:45 UTC) stay in
the ring for 96 days and become the main example once posted: run the same command with
`--gpu H100`.

The evidence file holds every hourly page reading (time, page address, sha256 of the page bytes,
parsed value), each cloud's day price and the median; the program takes the same median itself
from the posted values, so it cannot store a price the list does not support. The method is in [docs/METHOD.md](docs/METHOD.md) and has its own hash on-chain.

## The problem

Renting GPUs is now a big, everyday cost, and its price moves. A startup paying for H100 hours
has no simple way to lock next month's cost, and a GPU owner has none to lock next month's income. embr is built for
the people who rent or own the chips: plain sentences, daily pay, no margin calls.

## What embr is

- **A daily GPU-hour price.** One number per GPU per UTC day: the median of posted on-demand list
  prices at six clouds (Verda, Nebius, Lambda, CoreWeave, Civo, Hyperstack). Nothing estimated or
  bought from a data vendor. Every day has a public evidence file and its sha256 on-chain.
- **A monthly market per GPU.** 1 token = 1 GPU-hour of that month. A Long + Short pair costs the
  month's cap C and always pays exactly C between them:
  - **Long** pays the month's average daily price, each day clamped between a floor and a cap
    (lock a cost: renters).
  - **Short** pays the cap minus that average (lock an income: GPU owners).
  - The band is fixed before the month is listed: floor = 0.5x and cap = 2x the mean of five
    posted days.
- **Paid daily, fully backed, no liquidations.** Every pair is backed by C in tUSD in the series
  vault. A daily position collects what it has earned each day (`claim`, which anyone can press
  for anyone; money only goes to the stored payee). Collect or sell back any time.
- **Sentence trades.** "Lock my January H100 cost", "Lock what my GPUs earn", "Take a side". Each
  is one transaction: a Phoenix order book buy plus `stream_out` for daily pay.
- **"If..." triggers.** "If the H100 price goes above $X, buy N hours." The money is escrowed in
  the program; anyone can execute once the posted price meets the trigger, through a Phoenix
  trade made by the program itself (CPI from a PDA).
- **AI agent pocket.** Give an AI agent a budget, a cap per trade, a number of trades per day and
  an end date. The program enforces every cap (`AgentAllowance`); above the cap the agent can only
  ask you to approve. Tokens and positions always go to you, never to the agent.
- **Learn.** Who runs on which chips (labs as the face), today's price explained cloud by cloud,
  compute news (link + one line + credit), and a strip of compute-chain markets. Context only:
  embr never claims a lab's launch moves a chip's price.

## Sponsors and tools used

| | How embr uses it |
|---|---|
| **Chainlink CRE** | The CRE workflow (`apps/cre/embr-fix`) fetches the day's evidence file, recomputes it with the method code, and writes `{gpu, day, values, held_mask, evidence_hash}` through Chainlink's forwarder into `embr::on_report`. On devnet it runs with the CRE CLI `simulate --broadcast` and Chainlink's mock forwarder (Deploy Access is not enabled for our org), not a live DON. A standby keeper can post the same fix if the CRE run is late. See [docs/CRE.md](docs/CRE.md) |
| **Phoenix** | The order book. One Phoenix spot market per month per side (Long/tUSD, Short/tUSD); our keeper quotes both sides. User trades are a Phoenix Swap plus an embr instruction in one transaction; intents and agent trades are a Phoenix Swap made by the embr program from its Exec PDA. See [docs/PHOENIX.md](docs/PHOENIX.md) |
| **Helius** | Devnet RPC for the keeper, reader, API server and agent server |
| **Phantom, Solflare, Privy** | Logins: wallet-standard wallets, and Google or email (Privy Solana embedded wallets) |
| pm-AMM forecast questions | Live on devnet: `embr-resolve` settles pm-AMM bet vaults from embr's posted price; anyone presses resolve, nobody picks the winner ([docs/FORECAST.md](docs/FORECAST.md), demo run below it) |

## Why Solana

- **Daily pay is cheap enough to be real.** A `claim_many` pays many positions in one transaction
  for a 5,000-lamport base fee, every day of the month, pressed by anyone.
- **A real order book on-chain.** Phoenix gives a central limit order book the program can trade
  against directly (CPI with a PDA as trader, no seat needed), so "If..." triggers and agent
  trades execute on-chain at a price limit, in one transaction.
- **Composable tokens.** Long and Short are plain SPL tokens with Metaplex names; a wallet shows
  them, and anyone can move or sell them.
- **Chainlink CRE writes straight into the program** through the Solana forwarder interface (the
  mock forwarder on devnet), so the daily price lands where the money is.

## Repo layout

| Path | What |
|---|---|
| `programs/embr` | The Anchor program (Anchor 1.2.2, Solana CLI 4.1.2): index, series, positions, intents, agent allowance, faucet, Phoenix CPI |
| `crates/embr-math` | Pure math (band, owed, settle, median), shared by the program; mirrored in `packages/client` |
| `tools/model` | Python reference model that generates the golden vectors |
| `packages/client` | `@embr/client`: Codama client, actions, book previews, transaction builder |
| `packages/phoenix` | `@embr/phoenix`: hand-written Phoenix encoders and book decoder (no runtime deps) |
| `packages/sources` | Cloud page readers, the daily method, canonical evidence JSON |
| `packages/learn` | Learn data loaders (who runs on what, news, compute-chain strip) |
| `apps/reader` | Hourly page reader and daily evidence publisher |
| `apps/cre` | The Chainlink CRE workflow that writes the daily fix |
| `apps/keeper` | Demo clock, market maker, crank, intent executor, standby poster |
| `apps/api` | Live API + SSE relay + faucet (`api.embr.s0nderlabs.com`) |
| `apps/agent` | MCP server for the AI agent pocket |
| `apps/smoke` | The sign check page |
| `apps/web` | The web app (Vite, React): a sentence you fill in to lock a price, with the price line under it, plus Labs, News, Yours and a Pro view. Three modes: light, dark, glass. It logs in with Phantom, Solflare, Google or email and signs real devnet transactions; a price of your own in the sentence waits and then becomes the daily lock; Pro takes limit orders on open books, and a row of its order book sets the price; Yours connects an AI agent with its own budget and approves what it asks for above its limit (`/approve/<id>`); a first-visit guide explains embr and walks the page; a fast demo chip shows daily pay in minutes. `bun run dev` with the mock API (`apps/api`, `bun run dev:mock`) |
| `ops/` | Devnet bootstrap, E2E run, deploy, alerts, standby, `tx-links.ts`, `overclaim-scan.ts` |
| `docs/` | DESIGN, METHOD, CRE, PHOENIX, CONTRACT (API), ARCHITECTURE, JUDGES, TX-LINKS |

## Run the tests

```bash
anchor build                       # builds target/deploy/embr.so, which the LiteSVM tests load
cargo test -p embr                 # program tests in LiteSVM (real Phoenix and mock forwarder binaries)
cargo test -p embr-math            # math properties + golden vectors
python3 -m unittest discover -s tools/model
cd packages/client && bun test     # same for packages/{learn,phoenix,sources}, apps/{api,keeper,reader,agent}, apps/cre/embr-fix
bun ops/overclaim-scan.ts          # wording check on README, docs, learn data and the web app
bun ops/tx-links.ts                # regenerate docs/TX-LINKS.md from devnet
```

Counts from the latest run are in [docs/JUDGES.md](docs/JUDGES.md#tests).

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of the above on every push and
pull request except the LiteSVM program suite (it needs the Solana toolchain and the Phoenix
binary, so it runs locally). When CI is green, a push to `main` deploys `apps/web` to
https://embr.s0nderlabs.com (Cloudflare Worker `embr`), and a pull request gets its own preview
URL as a comment.

## Honest limits

- Devnet only. tUSD is a test dollar, not USDC.
- The daily price is **trust-minimized, not trustless**: our CRE workflow run or our standby
  keeper posts it, and anyone can check it against the public evidence and the on-chain hash.
- The demo month runs 10-minute days that replay real October 2026 prices, so a whole month of
  daily pay fits in a few hours. It is labelled demo everywhere.
- Not audited.

Built in the Solana Perps and Prediction Markets hackathon (Dec 2026).

## License

MIT, see [LICENSE](LICENSE).
