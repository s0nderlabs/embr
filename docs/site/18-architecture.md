---
slug: architecture
title: Architecture
description: How a cloud's posted price becomes one on-chain price per GPU a day, and which part runs where to pay every lock from it.
group: For builders and agents
order: 18
type: explanation
source: apps/reader/src/main.ts, apps/cre/embr-fix/main.ts, programs/embr/src/lib.rs, programs/embr-resolve/src/lib.rs, apps/keeper/src/keeper.ts, apps/keeper/src/markets.ts, apps/api/src/live/relay.ts, apps/agent/src/mcp.ts, ops/deploy/systemd, ops/standby/README.md, ops/alerts/check.ts, ops/daily/check.ts, .github/workflows/ci.yml, apps/web/wrangler.jsonc
checked: 2026-12-08
---

# Architecture

embr reads posted cloud prices, writes one price per GPU a day on Solana, and pays every lock from a fully backed program.

```text
[cloud price pages] -> [reader] -> [evidence files]
[evidence files] -> [Chainlink CRE workflow] -> [embr program]
[evidence files] -> [standby poster] -> [embr program]
[embr program] -> [embr-resolve] -> [pm-AMM forecasts]
[keeper] -> [Phoenix markets] and [embr program]
[web app] -> [Phoenix buy + daily pay] -> [embr program]
[agent MCP server] -> [embr program]
[embr program + Phoenix markets] -> [API] -> [web app, agents]
```

## The price path

- **Reader** (AWS box). Each hour it reads six clouds' public pricing pages. It keeps the price and a sha256 of the page, never the page.
- **Evidence files** (`https://files.embr.s0nderlabs.com`, a Cloudflare Worker). At 00:30 UTC the reader publishes yesterday's file per GPU. Files are write-once and carry their sha256 in the `x-embr-sha256` header.
- **Chainlink CRE workflow** (Mac, 00:45 UTC). It recomputes the price from the file with the same method code and writes it into the program. On devnet it runs as `cre workflow simulate --broadcast` with a mock forwarder, not a live Chainlink network ([CRE.md](../CRE.md)).
- **Standby poster** (inside the reader, 01:30 UTC). If a day is still missing, it posts the same values with `post_fix`, or `carry_fix` when the day did not price.

## On chain

- **embr program.** It holds the daily prices, the months and their vaults, locks and daily pay. Intents, agent limits and the tUSD faucet live here too.
- **embr-resolve.** It settles pm-AMM yes/no forecasts from embr's posted price. Anyone can trigger it.
- **Phoenix markets.** Each month has two Phoenix Legacy markets: Long/tUSD and Short/tUSD. Markets made from Dec 7 2026 go to the Phoenix Seat Manager, so any wallet can post limit orders ([CONTRACT.md](../CONTRACT.md)).

A lock at the price the sentence shows is one transaction: a Phoenix buy plus `stream_out`, which starts the daily pay.

## Services on the AWS box

Each runs as a systemd service under the `embr` user.

- **Keeper** (`embr-keeper`). It quotes both sides of every live month and pays daily positions with `claim_many`. It also runs the demo clock (10-minute days) and executes triggered intents. The Mac is its cold standby: `ops/standby/takeover.sh` moves it to the Mac, and `handback.sh` moves it back. The scripts refuse to run two keepers at once.
- **API** (`embr-api`, behind Caddy at `https://api.embr.s0nderlabs.com`). REST routes, a live event stream (SSE), the test-dollar faucet, and the data behind **Labs** and **News**. Its relay turns transactions into **History**, including limit orders placed, cancelled and withdrawn ([CONTRACT.md](../CONTRACT.md)).
- **Agent MCP server** (`embr-agent`). Hosted MCP over streamable HTTP under `/mcp` on the API host. An agent trades inside the limits you signed; above them it can only ask for approval.

In a takeover the Mac also runs the reader and the API behind a Cloudflare tunnel ([ops/standby/README.md](../../ops/standby/README.md)). The box holds no key that can upgrade the programs.

## The web app

A Vite and React app at `https://embr.s0nderlabs.com`, served by the Cloudflare Worker `embr`. It signs transactions in your browser. GitHub Actions deploys it on every push to `main` once the tests pass. Each pull request from the repo gets its own preview URL.

## Tests and watching

- **CI.** GitHub Actions runs on every push to `main` and every pull request. It runs the TypeScript tests, type-checks, CRE workflow tests, method model, math tests, a wording scan and a web build. The program's LiteSVM suite runs locally, since it needs the Solana toolchain.
- **Alerts.** Every 10 minutes the box checks for a late price, a stale reader or keeper, low SOL and a down API. Problems go out as Telegram messages. A Mac copy takes over if the box checker stops.
- **Daily check.** Twice a day the Mac recomputes yesterday's price from its evidence file and compares it with the chain. It also checks the demo month, the program's hash and the API.

## Stack

Rust and Anchor for the programs, TypeScript on Bun for the services, and Vite, React and Privy for the app.

## Run it locally

Clone the repo and follow the README's [Run the tests](../../README.md#run-the-tests) section. It lists the test command for each part.

## Learn more

- [The daily GPU price](07-the-daily-price.md)
- [API](16-api.md)
- [Program and addresses](17-program.md)
