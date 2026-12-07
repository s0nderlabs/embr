---
slug: api
title: API
description: Public JSON and a live event stream for embr's daily GPU price, months, order books and wallets, with no key and no sign-up.
group: For builders and agents
order: 16
type: reference
source: apps/api/src/server-live.ts, apps/api/src/live/app.ts, apps/api/src/live/views.ts, apps/api/src/live/faucet.ts, apps/api/src/live/agentpair.ts, apps/api/src/live/validate.ts, apps/api/src/live/env.ts, packages/client/src/types.ts
checked: 2026-12-08
---

# API

The embr API at `https://api.embr.s0nderlabs.com` answers anyone in JSON, with no key and no sign-up.

> [!NOTE]
> Solana devnet only. Every dollar here is a test dollar (tUSD). The responses on this page are real, read on Dec 7 2026 (devnet), and trimmed where long. Live values have moved since.

## Basics

- **Base URL:** `https://api.embr.s0nderlabs.com`
- **No key.** Every route answers anyone. The two routes that change something (`POST /v1/faucet`, `POST /v1/agent/pair`) carry their own checks, listed with them.
- **Money and prices** are micro-dollars written as text: `"4550000"` is $4.55.
- **Hours** are token base units with 6 decimals, written as text. One token is one GPU-hour, so `"100000000"` is 100 GPU-hours.
- **Times** are unix seconds. `day` counts UTC days since 1970-01-01. `month` is `year × 12 + (month − 1)`, so January 2027 is `24324`.
- **GPU ids:** `H100`, `H200`, `B200`, and `dH100`, the demo index (one day every 10 minutes).
- **Freshness:** the server re-reads the chain every 45 seconds. Events reach the stream as the server sees each new transaction.
- **Rate limits:** the API sets none on read routes. The faucet allows 5 requests per IP an hour, 30 an hour in total, and one drip per wallet a day. Pairing allows 10 per IP an hour.
- **CORS:** browsers may call the API from `embr.s0nderlabs.com` and its subdomains, `*.workers.dev` previews and `localhost`. Other sites get no `Access-Control-Allow-Origin` header, so their pages cannot read the answer. curl, servers and agents are not affected.
- **Full wire contract:** every type and field is in [CONTRACT.md](../CONTRACT.md).

## All routes

| Route | What you get |
|---|---|
| `GET /health`, `GET /status` | Whether the server, its RPC link and its chain view are healthy |
| `GET /v1/config` | Addresses, GPUs, faucet amounts, explorer links |
| `GET /v1/index/{gpu}/today` | The newest daily price, each cloud's price and the evidence file |
| `GET /v1/index/{gpu}/history` | Every daily price for one GPU |
| `GET /v1/explain/{gpu}` | The newest price taken apart, cloud by cloud |
| `GET /v1/method/{gpu}` | The rules and the clouds behind a GPU's price |
| `GET /v1/evidence/{gpu}/{date}` | A redirect to one day's evidence file |
| `GET /v1/evidence/demo/{series}/{day}` | The same for a demo day |
| `GET /v1/series` | Every month: floor, cap, quote, markets |
| `GET /v1/series/{address}` | One month plus each day applied to it |
| `GET /v1/quotes/{series}` | Best prices to lock a cost or an income now |
| `GET /v1/book/{series}` | One side's order book on Phoenix |
| `GET /v1/trades/{series}` | Recent fills, newest first |
| `GET /v1/holdings` | A wallet's tUSD, SOL and month tokens |
| `GET /v1/positions` | A wallet's locks |
| `GET /v1/orders` | A wallet's resting limit orders and fills to withdraw |
| `GET /v1/intents` | A wallet's locks that wait for a price |
| `GET /v1/activity` | Recent on-chain events in plain sentences |
| `GET /v1/agent/allowances` | A wallet's agent pockets |
| `GET /v1/agent/approvals/{id}` | One agent trade waiting for its owner |
| `POST /v1/agent/pair` | Pair an agent (needs a wallet signature) |
| `POST /v1/preview` | What a trade, close or waiting lock would cost |
| `POST /v1/faucet` | Send a wallet test dollars and devnet SOL |
| `GET /v1/stats` | Wallets, locks, money paid out, prices posted |
| `GET /v1/news` | Compute news: link, one line, source |
| `GET /v1/learn/who-runs-on-what` | Which chips each AI lab runs on, with sources |
| `GET /v1/learn/labs` | A short profile of each lab |
| `GET /v1/learn/updated` | When news and lab facts were last checked |
| `GET /v1/phoenix/compute-chain` | Phoenix perps on chip and cloud companies |
| `GET /v1/forecasts` | An empty list on devnet |
| `GET /v1/stream` | Live events (Server-Sent Events) |

`{gpu}` is case-sensitive: `H100` works, `h100` does not. `{series}` and `{address}` are a month's address from `/v1/series`.

## Service

### GET /health

Says whether the server, its RPC link and its chain view are healthy.

```bash
curl -s https://api.embr.s0nderlabs.com/health
```

Trimmed to H100 and the main fields:

```json
{
  "ok": true,
  "mock": false,
  "now": 1796661983,
  "rpc": { "ok": true, "slot": 530526849, "latencyMs": 178 },
  "chain": { "initialized": true, "programId": "embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj", "gpus": 4, "series": 13, "positions": 24, "lastRefreshError": null },
  "lastFix": {
    "H100": { "day": 20793, "date": "2026-12-06", "value": "4550000", "writer": "cre", "status": "full", "postedTs": 1796604343, "ageSecs": 57640 }
  },
  "faucet": { "operator": "G5FTSGGzjiFeTRd7rSZ4paWs6B94Kx3J5p5dyMuVtLvZ", "enabled": true },
  "sse": { "clients": 3, "ring": 500, "wsConnected": true }
}
```

- `ok`: `true` when the RPC answers and the last chain read worked.
- `lastFix`: the newest daily price of each GPU, who wrote it (`writer`) and how old it is (`ageSecs`).
- `faucet.enabled`: whether the faucet can send right now.
- `sse.ring`: how many recent events the stream can replay.

### GET /status

A shorter health answer.

```bash
curl -s https://api.embr.s0nderlabs.com/status
```

```json
{"ok":true,"lastFix":{"H100":{"day":20793,"writer":"cre","postedTs":1796604343},"B200":{"day":20793,"writer":"cre","postedTs":1796604740},"H200":{"day":20793,"writer":"cre","postedTs":1796604345},"dH100":{"day":21017,"writer":"standby","postedTs":1796661521}},"sseClients":3,"rpcCreditsUsed":1588,"now":1796661983}
```

- `rpcCreditsUsed`: RPC requests the server has made since it started.

### GET /v1/config

Everything a client needs to start: addresses, GPUs, faucet amounts and explorer links.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/config
```

Trimmed to the main fields, with one item of each list:

```json
{
  "clientVersion": "0.1.0",
  "contractVersion": 1,
  "cluster": "devnet",
  "programId": "embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj",
  "phoenixProgramId": "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY",
  "usdMint": "7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC",
  "turnstileSiteKey": null,
  "evidenceBase": "https://files.embr.s0nderlabs.com/evidence",
  "mcpUrl": "https://api.embr.s0nderlabs.com/mcp",
  "faucet": { "tusd": "10000000000", "sol": "20000000", "cooldownSecs": 86400 },
  "tokens": [
    { "mint": "Bkt61uAU5L3uebzPYQyVNybUJzQa1tRqEvUM7vaRT9Vv", "name": "embr H100 January 2027 Long", "symbol": "H100JAN27L", "side": "long", "series": "Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h", "gpu": "H100", "demo": false }
  ],
  "explorer": { "tx": "https://explorer.solana.com/tx/{signature}?cluster=devnet", "address": "https://explorer.solana.com/address/{address}?cluster=devnet", "market": "https://explorer.solana.com/address/{address}?cluster=devnet" },
  "gpus": [
    { "id": "H100", "realId": "H100", "label": "H100", "demo": false, "daySecs": 86400, "nextFixTs": 1796689800 },
    { "id": "dH100", "realId": "H100", "label": "H100 demo", "demo": true, "daySecs": 600, "nextFixTs": 1796662085 }
  ],
  "defaultGpu": "H100",
  "demoId": "dH100",
  "cre": { "badge": "Chainlink CRE", "line": "Posted by embr's Chainlink CRE workflow." },
  "nextFixTs": 1796689800,
  "now": 1796661984,
  "mock": false
}
```

- `faucet`: one drip is 10,000 tUSD (`tusd`) and 0.02 devnet SOL (`sol`, in lamports), once every `cooldownSecs` (one day).
- `tokens`: every mint embr uses: tUSD, then a Long and a Short token per month.
- `gpus[].nextFixTs`: when that GPU's next daily price is due.
- `cre`: the exact words the app shows beside a price. The full `tooltip` says the workflow runs with the CRE CLI on devnet, not a live Chainlink network.
- `mcpUrl`: the base path of the agent connector. A working connector link carries a private token, and only pairing gives it out ([Pair an agent](15-agents.md)).

## The daily price

### GET /v1/index/{gpu}/today

The newest daily price for one GPU, with each cloud's price and the evidence file.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/index/H100/today
```

Trimmed to two of the six clouds:

```json
{
  "gpu": "H100",
  "day": 20793,
  "date": "2026-12-06",
  "value": "4550000",
  "prevValue": "4550000",
  "status": "full",
  "n": 6,
  "fresh": 6,
  "late": false,
  "writer": "cre",
  "postedTs": 1796604343,
  "signature": "5f58daUyUS5qM6o9ZqTV8WX2duw2DFzniqTYvmXstj15XS8WAH3hkk7fNapA7J22Z5pYXPJvkeFquszi4byNseji",
  "evidenceUrl": "https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json",
  "evidenceHash": "9488c47d53153801f0c5cc360e132974b3df560cdfa31e348e21db75d702c157",
  "methodHash": "3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb",
  "clouds": [
    { "cloud": "verda", "label": "Verda", "price": "5560000", "state": "ok", "reads": 24, "url": "https://api.verda.com/v1/instance-types" },
    { "cloud": "nebius", "label": "Nebius", "price": "4500000", "state": "ok", "reads": 24, "url": "https://docs.nebius.com/compute/resources/pricing.md" }
  ],
  "live": { "provisional": "4550000", "readsSoFar": 17 },
  "nextFixTs": 1796689800
}
```

- `value`: the price for the UTC day in `date`. Here, $4.55 per H100-hour on Dec 6 2026.
- `n`: prices in the median. `fresh`: how many were read that day. Five or more fresh gives `status: "full"`, three or four gives `"degraded"`.
- `writer`: `cre` (embr's Chainlink CRE workflow, run as `cre workflow simulate --broadcast` on devnet) or `standby` (embr's standby poster).
- `signature`: the devnet transaction that wrote the price. [View this one on Solana Explorer](https://explorer.solana.com/tx/5f58daUyUS5qM6o9ZqTV8WX2duw2DFzniqTYvmXstj15XS8WAH3hkk7fNapA7J22Z5pYXPJvkeFquszi4byNseji?cluster=devnet).
- `evidenceUrl`, `evidenceHash`: the public file behind the price, and its SHA-256. The program stores that hash with the price.
- `clouds[].state`: `ok`, `stale`, `failed`, or `beside` (shown, not in the median). `reads` counts that cloud's good reads that day.
- `live`: reads so far for the day not yet posted, with a provisional value.

### GET /v1/index/{gpu}/history

Every daily price for one GPU, oldest first. Add `?from=` and `?to=` with day numbers to cut it.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/index/H100/history
```

Trimmed to the first and last of 51 points:

```json
{
  "gpu": "H100",
  "points": [
    { "day": 20727, "date": "2026-10-01", "value": "3820000", "status": "full", "seeded": true, "clouds": { "verda": "3640000", "nebius": "4500000", "lambda": "3990000", "coreweave": "6160000", "civo": "2990000", "hyperstack": "3200000" } },
    { "day": 20793, "date": "2026-12-06", "value": "4550000", "status": "full", "seeded": false, "writer": "cre", "signature": "5f58daUyUS5qM6o9ZqTV8WX2duw2DFzniqTYvmXstj15XS8WAH3hkk7fNapA7J22Z5pYXPJvkeFquszi4byNseji", "clouds": { "verda": "5560000", "nebius": "4500000", "lambda": "4590000", "coreweave": "8070000", "civo": "2990000", "hyperstack": "3840000" } }
  ],
  "gaps": [ { "from": 20777, "to": 20791 }, { "from": 20792, "to": 20792 } ]
}
```

- `seeded: true`: a day recorded before launch, off chain, shown for context. On-chain days carry `writer` and `signature`.
- `clouds`: each cloud's price that day.
- `gaps`: runs of days with no price.

### GET /v1/explain/{gpu}

The newest price taken apart: each cloud, whether it counted, and the median.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/explain/H100
```

Trimmed to two clouds:

```json
{
  "gpu": "H100",
  "day": 20793,
  "date": "2026-12-06",
  "today": "4550000",
  "clouds": [
    { "cloud": "lambda", "label": "Lambda", "price": "4590000", "url": "https://lambda.ai/pricing", "fetchedAt": null, "state": "ok", "inMedian": true },
    { "cloud": "civo", "label": "Civo", "price": "2990000", "url": "https://www.civo.com/pricing", "fetchedAt": null, "state": "ok", "inMedian": true }
  ],
  "median": "4550000",
  "n": 6,
  "note": "Middle of 6 cloud prices, rounded to the cent."
}
```

- `inMedian`: whether this cloud's price counted.
- `note`: the median in one plain sentence.

### GET /v1/method/{gpu}

The written rules and the clouds behind one GPU's price.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/method/H100
```

Trimmed to two clouds:

```json
{
  "gpu": "H100",
  "methodHash": "3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb",
  "clouds": [
    { "cloud": "coreweave", "label": "CoreWeave", "url": "https://www.coreweave.com/pricing" },
    { "cloud": "hyperstack", "label": "Hyperstack", "url": "https://www.hyperstack.cloud/gpu-pricing" }
  ],
  "rules": { "minReads": 12, "holdDays": 5, "full": 5, "degraded": 3, "postUtc": "00:30", "graceSecs": 21600 },
  "text": "Every UTC hour embr reads each listed cloud's public on-demand price for one GPU-hour. A cloud with at least 12 good reads that day gets a day price (FRESH); a cloud that misses keeps its last day price for up to 5 days (HELD). The daily value is the median of the FRESH and HELD prices, rounded to the cent. Five or more FRESH clouds: full. Three or four: degraded. Fewer: the previous day's price is carried. The fix is written on-chain at about 00:30 UTC by embr's Chainlink CRE workflow, or by the standby keeper if that run is missed. The evidence file for every day is public and its hash is on-chain, so anyone can recompute the value."
}
```

- `rules.minReads`: good reads a cloud needs in a day to count fresh.
- `rules.holdDays`: how many days a missed cloud keeps its last price.
- `rules.postUtc`: about when each day's price is written.
- `text`: the method in plain words. [The daily GPU price](07-the-daily-price.md) explains it.

### GET /v1/evidence/{gpu}/{date}

Redirects to one day's evidence file. `{date}` is `YYYY-MM-DD`.

```bash
curl -sI https://api.embr.s0nderlabs.com/v1/evidence/H100/2026-12-06
```

```text
HTTP/2 302
location: https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json
```

- The file lists every hourly read of every cloud: the page URL, the SHA-256 of what was fetched, the time and the value read.
- Its SHA-256 equals `evidenceHash` above. Check it yourself:

```bash
curl -s https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json | shasum -a 256
```

```text
9488c47d53153801f0c5cc360e132974b3df560cdfa31e348e21db75d702c157  -
```

### GET /v1/evidence/demo/{series}/{day}

The same redirect for a demo day. `{day}` is a day number.

```bash
curl -sI https://api.embr.s0nderlabs.com/v1/evidence/demo/CXs9WFofbTHHxFXdkNqUvepo6NbrXdtpMEuDzUmoUNxg/21017
```

```text
HTTP/2 302
location: https://files.embr.s0nderlabs.com/evidence/demo/CXs9WFofbTHHxFXdkNqUvepo6NbrXdtpMEuDzUmoUNxg/21017.json
```

## Months and order books

### GET /v1/series

Every month, listed or settled, with its floor, cap, live quote and markets. Add `?gpu=H100` for one GPU.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/series?gpu=H100"
```

```json
[
  {
    "address": "Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h",
    "gpu": "H100",
    "realGpu": "H100",
    "demo": false,
    "month": 24324,
    "monthLabel": "January 2027",
    "label": "H100 January 2027",
    "startDay": 20819,
    "startTs": 1798761600,
    "daySecs": 86400,
    "n": 31,
    "k": 0,
    "floor": "2250000",
    "cap": "9100000",
    "x0": "4550000",
    "bandGrade": "seeded",
    "s": "0",
    "lastX": null,
    "longMint": "Bkt61uAU5L3uebzPYQyVNybUJzQa1tRqEvUM7vaRT9Vv",
    "shortMint": "DwxAxW7sKS9Jd96H9TQGw69QdW2cZDfLUDMk1vHjAHu7",
    "vault": "EzZbU6UhfY5orbkbKV3oUYxHycxzF7BDvuA9YpUsFnVb",
    "markets": { "long": "DS43RS8JDsooDpzxJ5gbHiUTDbGjWZmHtVYn466oZuJ7", "short": "DWU1eB4BRX1F6HEeY4D4YVcXQc23qfEgLM4EdXYSxTeT" },
    "status": "upcoming",
    "fair": "4550000",
    "cone": { "low": "2250000", "high": "9100000" },
    "quote": { "bid": "4520000", "ask": "4580000", "longPrice": "4580000", "shortPrice": "4580000", "shortBid": "4520000", "shortAsk": "4580000", "validUntil": 1796662509, "fresh": true },
    "nextFixTs": 1796689800
  }
]
```

- On Dec 7 2026 the list held 13 months: January 2027 for H100, H200 and B200, plus ten demo months.
- `status`: `upcoming` (listed, not started), `active` (paying daily), `final` (all days in).
- `floor`, `cap`: each day's price counts only between these two. Here $2.25 and $9.10.
- `n`: days in the month. `k`: days applied so far.
- `quote.longPrice`: what one hour costs to lock a cost now. `quote.shortPrice`: what one Short hour costs now. The income an owner locks is `cap` minus `shortPrice`.
- `markets`: the month's two Phoenix Legacy markets, one for Long and one for Short.
- `fair`: a Long hour's value at the last daily price. `cone`: the least and most a Long hour can be worth.

### GET /v1/series/{address}

One month, plus each day applied to it in `fixes`.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/series/CXs9WFofbTHHxFXdkNqUvepo6NbrXdtpMEuDzUmoUNxg
```

The same fields as one `/v1/series` item, then the list. Trimmed to the newest day applied to a demo month:

```json
{
  "address": "CXs9WFofbTHHxFXdkNqUvepo6NbrXdtpMEuDzUmoUNxg",
  "gpu": "dH100",
  "k": 19,
  "n": 31,
  "status": "active",
  "fixes": [
    { "k": 19, "day": 21018, "date": "2027-07-19", "x": "4550000", "c": "4550000", "forced": false, "status": "full", "writer": "standby" }
  ]
}
```

- `x`: the day's price. `c`: the same price held between floor and cap, the value that pays.
- `fixes` is empty before a month starts.

### GET /v1/quotes/{series}

The best prices to lock a cost or an income right now, taken from the Phoenix books.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/quotes/Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h
```

```json
{"series":"Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h","bid":"4520000","ask":"4580000","longPrice":"4580000","shortPrice":"4580000","shortBid":"4520000","shortAsk":"4580000","validUntil":1796662509,"postedTs":1796661909,"fair":"4550000","cone":{"low":"2250000","high":"9100000"}}
```

- `bid`, `ask`: the Long book. `shortBid`, `shortAsk`: the Short book.
- `postedTs`: when the books last changed.

### GET /v1/book/{series}

One side's order book on Phoenix, the top 10 levels, best first. `?side=long` (the default) or `?side=short`.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/book/Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h?side=long"
```

```json
{
  "series": "Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h",
  "side": "long",
  "market": "DS43RS8JDsooDpzxJ5gbHiUTDbGjWZmHtVYn466oZuJ7",
  "bids": [ { "price": "4520000", "size": "50000000" }, { "price": "4500000", "size": "50000000" } ],
  "asks": [ { "price": "4580000", "size": "50000000" }, { "price": "4600000", "size": "50000000" } ],
  "last": "4590000",
  "spread": "60000",
  "updatedTs": 1796661907,
  "openBook": true
}
```

- `size`: hours at that price. `"50000000"` is 50 hours.
- `openBook: true`: any wallet can rest a limit order on this market. The app offers a waiting order only then.

### GET /v1/trades/{series}

Recent fills, newest first. `?side=long|short` picks one book; without it you get both. `?limit=` is 1 to 200, default 50.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/trades/Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h?limit=2"
```

```json
[
  { "ts": 1796646328, "price": "4590000", "size": "100000000", "takerSide": "buy", "signature": "4NsVuwb3mt5f5i8MxVumjgTixGbEZaDgVFwwkj78cr5o6R7vEWMsuCinTw2pmDdYirxxn8wDUgEpVkhNffTnhzYs" },
  { "ts": 1796606627, "price": "4580000", "size": "1000000", "takerSide": "buy", "signature": "kQJaJvnrANNYdUNaqvWHAkvjPxA3L7XRGjoRwuoBkBobQ6MHcPmfsZnX2Xq2HeCGK6iyEWLtfd3xmJ842JFAumN" }
]
```

- `takerSide`: whether the trade that filled was a buy or a sell.
- `signature`: the devnet transaction. The first row is 100 hours bought at $4.59.

## A wallet

Each route here takes `?owner=` with a wallet address, and leaving it out gives `400`. `/v1/activity` is the exception: its `?wallet=` is optional. The examples use embr's keeper wallet (`FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP`), which quotes the books, or another devnet wallet where the keeper's list is empty.

### GET /v1/holdings

A wallet's tUSD, SOL and month tokens, each with a dollar value.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/holdings?owner=FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP"
```

Trimmed to one month:

```json
{
  "owner": "FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP",
  "tusd": "86652485054",
  "solLamports": "384789475",
  "series": [
    { "series": "Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h", "gpu": "H100", "month": 24324, "longBalance": "50000000", "shortBalance": "257000000", "longValue": "226000000", "shortValue": "1161640000" }
  ],
  "forecasts": []
}
```

- `longBalance`, `shortBalance`: hours held. `longValue`, `shortValue`: their worth at the best bid (fair value when the book is empty). A settled month uses its final value.

### GET /v1/positions

A wallet's locks, open ones first.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/positions?owner=3JNxGdhbBxX1PDwjGth97AJNW3FpAGcfbkMnNZ9q4ySb"
```

Trimmed to one lock, a closed 2-hour lock on the H100 demo (devnet, read Dec 8 2026):

```json
[
  {
    "address": "B6UL8Tm4xE1JFxo2naFoApy4Cp4CbvicVk5Vx7RFhqaz",
    "series": "gLYqeT3qbjxBpmEgas6oR9zpVUb9p7agouyHBqd3yhw",
    "gpu": "dH100",
    "owner": "3JNxGdhbBxX1PDwjGth97AJNW3FpAGcfbkMnNZ9q4ySb",
    "id": "2",
    "nonce": "1796644120612",
    "side": "long",
    "q": "2000000",
    "paid": "8288000",
    "owed": "8288000",
    "claimable": "0",
    "daily": true,
    "closed": true,
    "payee": "3JNxGdhbBxX1PDwjGth97AJNW3FpAGcfbkMnNZ9q4ySb",
    "rentPayer": "FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP",
    "openedK": 20,
    "nextPayTs": null
  }
]
```

- `side`: `long` locks a cost, `short` locks an income. `q`: hours.
- `owed`: what the lock has earned so far. `paid`: what has reached `payee`. `claimable`: the difference.
- `daily: true`: embr's keeper pays it every day. `false`: the owner collects.
- `nextPayTs`: the next payout, or `null` once closed or final.

### GET /v1/orders

A wallet's resting limit orders from **Pro**, fills waiting to be withdrawn, and the markets where it holds a seat.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/orders?owner=FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP"
```

Trimmed to one order and one seat (the keeper had 32 orders and 8 seats):

```json
{
  "orders": [
    { "id": "a-543-1507", "series": "4qqB7tbB75gYaYEYTER3z6ceANfqEkMu5wf6YP34QKy7", "gpu": "H200", "month": 24324, "side": "long", "way": "sell", "price": "5430000", "q": "50000000" }
  ],
  "unsettled": [],
  "seats": [
    { "series": "Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h", "side": "long" }
  ]
}
```

- `id`: the order's handle, used to cancel it. `way`: `buy` or `sell`. `q`: hours still resting.
- `unsettled`: money (`usd`) and hours (`q`) from fills, waiting to be withdrawn to the wallet.
- `seats`: markets where the wallet's next order claims no new seat and pays no seat deposit.

### GET /v1/intents

A wallet's locks that wait for a price, open ones first, then past ones. The app shows them under **Yours**, **Waiting**.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/intents?owner=3JNxGdhbBxX1PDwjGth97AJNW3FpAGcfbkMnNZ9q4ySb"
```

Trimmed to one:

```json
[
  { "address": "2GHPnoF1RjKiPtqpZgozQawhVJCrNUcF1ASgatp5ApEy", "owner": "3JNxGdhbBxX1PDwjGth97AJNW3FpAGcfbkMnNZ9q4ySb", "series": "gLYqeT3qbjxBpmEgas6oR9zpVUb9p7agouyHBqd3yhw", "gpu": "dH100", "nonce": "1796644124436", "positionNonce": "1796644124437", "side": "short", "q": "2000000", "triggerKind": "above", "triggerValue": "10000", "maxPrice": "4200000", "daily": true, "expiry": 1799236123, "createdDay": 20989, "escrow": "8400000", "state": "executed", "executedSignature": "2XNPFbo4M3kWoZECtWQ6C2e6apmenJoA8XvXd4mUX1Roko6yyCxFnxHSHzYTBu6LSfVKAWQNRnDFdwpAebsp851u" }
]
```

- `triggerKind`, `triggerValue`: the price condition (`above` or `below`).
- `maxPrice`: the most it may pay per hour. `escrow`: money set aside for it.
- `state`: `open`, `executed`, `cancelled` or `expired`. `executedSignature`: the transaction that ran it, once executed.

### GET /v1/activity

Recent on-chain events, newest first, each with a plain sentence. Without `?wallet=` it is the public feed. `?limit=` is 1 to 200, default 50.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/activity?limit=1"
```

```json
[
  { "id": "act:530524888:4h4A3nRKXszofsynyvHMyNpjdpkosHwZWThSAt6TYogjPfyuDQxfk3mEK9EUZwNmpdrLUwRgFtygUgJZFxPwFt8z:0", "type": "fix_posted", "ts": 1796661521, "signature": "4h4A3nRKXszofsynyvHMyNpjdpkosHwZWThSAt6TYogjPfyuDQxfk3mEK9EUZwNmpdrLUwRgFtygUgJZFxPwFt8z", "actor": null, "actorLabel": "embr standby keeper", "summary": "H100 demo price for Jul 18: $4.55 per GPU-hour", "amount": "4550000", "gpu": "dH100" }
]
```

- `type`: the event kind, the same names as the stream.
- `summary`: the sentence the app shows.
- `actorLabel`: a name when the event comes from embr's price writer, its keeper or an agent.

## Agents

### GET /v1/agent/allowances

A wallet's agent pockets: budget, caps and what the agent has spent. A disconnected pocket stays in the list as history.

```bash
curl -s "https://api.embr.s0nderlabs.com/v1/agent/allowances?owner=FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP"
```

The keeper has no agent pocket, so its list is empty:

```json
[]
```

Each item carries these fields:

- `agent`: the agent's own key. `agentLabel`: its name.
- `budget`: the pocket. `spent`: what the agent has used. `escrow`: what is still held for the agent.
- `capPerTrade`, `tradesPerDay`: the agent's limits. A bigger trade needs the owner's approval.
- `tradesToday`, `endTs`: trades used today, and when the pocket ends.
- `state`: `active`, `expired`, `revoked` or `exhausted`. `revoked` means the owner disconnected the agent and got the escrow back.
- `pendingApprovals`: the ids of trades waiting for the owner, for `/v1/agent/approvals/{id}`.

### GET /v1/agent/approvals/{id}

One trade an agent asked its owner to approve, with a preview. The `id` comes from the `agent_approval_needed` event, inside its `approveUrl`.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/agent/approvals/unknown-id
```

```json
{"error":"NotFound","message":"unknown approval"}
```

- A known id returns `owner`, `agent`, `series`, `side`, `q`, `maxPrice`, `reason`, `expiresTs`, `state`, and a `preview` shaped like the trade preview below.

### POST /v1/agent/pair

Pairs an agent with a wallet. It needs the wallet's signature, so there is no copy-paste example. The steps are in [Pair an agent](15-agents.md).

- Body: `{owner, ts, signature}`. The signature covers a three-line message with the owner and `ts`, and is good for 300 seconds, once.
- Answer: `{agentPubkey, pairingId, mcpUrl}`. `mcpUrl` is the private connector link; it is shown once.
- Errors: `400` for a bad body, `401` for a bad, stale or reused signature.
- `429` `RateLimited` past 10 per IP an hour, `503` when pairing is off.

## Previews

### POST /v1/preview

What a trade, a close or a waiting lock would cost, read from the live books. It sends nothing.

The app's sentence "Lock my January H100 cost at $4.64 for 100 hours." (illustrative) becomes this preview:

```bash
curl -s -X POST https://api.embr.s0nderlabs.com/v1/preview \
  -H 'content-type: application/json' \
  -d '{"kind":"trade","series":"Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h","side":"long","action":"buy","q":"100000000","daily":true}'
```

```json
{
  "ok": true,
  "venue": "phoenix",
  "avgPrice": "4590000",
  "worstPrice": "4600000",
  "bestPrice": "4580000",
  "slippageBps": 43,
  "feeUsd": "0",
  "maxFillable": "100000000",
  "cost": "459000000",
  "maxLoss": "234000000",
  "bestCase": "451000000",
  "worstCase": "-234000000",
  "dailyPayEstimate": "7419354",
  "paidNow": "225000000",
  "rentLamports": "4579680",
  "networkFeeLamports": "5000"
}
```

On devnet, read Dec 7 2026, the book filled it at an average $4.59 an hour:

- `cost`: $459.00 leaves your account.
- `paidNow`: $225.00 comes straight back in the same transaction. Your net cost is $234.00.
- `maxLoss`, `worstCase`: the most you can lose on the month, $234.00.
- `bestCase`: the most you can gain, $451.00.
- `dailyPayEstimate`: about $7.42 a day at today's price.
- `rentLamports`: refundable account rent, in lamports. `feeUsd`: $0.

Other kinds:

| `kind` | Required fields |
|---|---|
| `trade` | `series`, `side` (`long` or `short`), `action` (`buy` or `sell`), `q`; optional `daily`, `maxPrice` on a buy, `minPrice` on a sell |
| `exit` | `position` (a position address): what closing it early returns |
| `intent` | `series`, `side`, `q`, `maxPrice`, `expiry` (unix seconds): the escrow a waiting lock needs |

`side: "short"` with `action: "buy"` previews an income lock. A missing field gives `400` with its name, for example `{"error":"BadRequest","message":"missing field: series"}`.

## Test dollars

### POST /v1/faucet

Sends a wallet 10,000 tUSD and 0.02 devnet SOL, once a day per wallet. This page does not run it, because it sends tokens.

```bash
curl -s -X POST https://api.embr.s0nderlabs.com/v1/faucet \
  -H 'content-type: application/json' \
  -d '{"wallet":"<your devnet wallet address>"}'
```

- Answer: `{signature, tusd, sol, nextDripTs}`.
- `429` `FaucetCooldown` with `retryAt` when the wallet already had its drip today.
- `429` `RateLimited` past 5 per IP an hour or 30 an hour in total.
- `403` `FaucetCapReached` when the faucet's total cap is used up. `400` when `wallet` is not a plain wallet address.
- `turnstileToken` is needed only when `/v1/config` shows a `turnstileSiteKey`. It was `null` on Dec 7 2026.

## Numbers and context

### GET /v1/stats

Totals for the whole devnet build, without embr's own wallets.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/stats
```

```json
{"wallets":17,"positions":4,"paidOutTotal":"1160853586","fixesPosted":293,"intentsExecuted":4,"agentTrades":12,"excludesOurAddresses":true,"asOf":1796661984}
```

- `positions`: open locks. `paidOutTotal`: $1,160.85 in test dollars paid to locks so far.
- `fixesPosted`: daily prices written on chain, demo days included.

### GET /v1/news

Compute news: a link, one line and the source, never a copied article. Add `?gpu=H100` for one GPU's news plus general news.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/news
```

Trimmed to one of 20:

```json
[
  { "id": "n-2026-12-07-chronoscale-72-percent", "date": "2026-12-07", "title": "ChronoScale renews a GPU compute contract at a 72% higher price", "summary": "The Nasdaq-listed compute provider extended an AI customer's capacity deal by 18 months, with the price per unit of compute up 72% on the old contract.", "url": "https://www.manilatimes.net/2026/12/07/tmt-newswire/globenewswire/chronoscale-secures-72-price-increase-on-existing-gpu-compute-capacity-through-18-month-contract-extension/2484907", "source": "GlobeNewswire via The Manila Times", "image": "https://www.manilatimes.net/manilatimes/uploads/images/2026/12/07/1339231.jpg", "gpus": [] }
]
```

- `gpus`: GPUs the story is about. Empty means general.
- `image`: the publisher's own preview picture, linked, optional.

### GET /v1/learn/who-runs-on-what

Which chips each AI lab runs on, with a source for each. This is context, not a price signal.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/learn/who-runs-on-what
```

Trimmed to one of 12 labs and one chip:

```json
{
  "asOf": "2026-12-07",
  "labs": [
    { "lab": "Anthropic", "displayName": "Claude", "hero": true, "heroOrder": 1, "models": ["Claude"], "chips": [ { "chip": "AWS Trainium (Trainium2, Trainium3)", "gpuId": null, "clouds": ["AWS"], "source": "Anthropic", "sourceUrl": "https://www.anthropic.com/news/anthropic-amazon-compute", "asOf": "2026-04-20", "confidence": "confirmed" } ] }
  ]
}
```

- `gpuId`: set only when the chip is one embr lists (`H100`, `H200`, `B200`).
- `confidence`: `confirmed` or `reported`.

### GET /v1/learn/labs

A short profile of each lab, in the same order.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/learn/labs
```

Trimmed to one lab and one model:

```json
{
  "asOf": "2026-12-07",
  "labs": [
    { "lab": "Anthropic", "about": "Claude is a family of AI models and the assistant built on them, used for writing, analysis and coding. Anthropic, the San Francisco company that makes it, also builds Claude Code.", "founded": "2021", "based": "San Francisco, United States", "ledBy": "Dario Amodei", "people": "About 5,300", "site": "anthropic.com", "models": [ { "name": "Claude Fable 5.2", "out": "Nov 2026" } ], "sources": [ { "name": "Wikipedia", "url": "https://en.wikipedia.org/wiki/Anthropic" } ] }
  ]
}
```

- `models[].out`: the release month, or `""` when it is not published.

### GET /v1/learn/updated

When the news and the lab facts were last checked.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/learn/updated
```

```json
{"news":"2026-12-07T14:40:43Z","whoRunsOnWhat":"2026-12-07","labs":"2026-12-07"}
```

### GET /v1/phoenix/compute-chain

Phoenix perps on chip and cloud companies, with funding said in words. Context only: a company's share price is not a GPU-hour price.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/phoenix/compute-chain
```

Trimmed to one of four markets:

```json
{
  "asOf": 1796661986,
  "marketOpen": true,
  "markets": [
    { "symbol": "NVDA", "name": "NVIDIA", "mark": "130660000", "change24h": "-6.88", "fundingAnnualPct": "6.70", "per1000PerDay": "183561", "payer": "longs", "sentence": "Longs pay shorts about $0.18 a day per $1,000." }
  ],
  "twoWays": [
    { "venue": "embr", "title": "The GPU-hour itself", "line": "Lock or earn the daily rental price of an H100, H200 or B200. Paid daily, fully backed.", "href": "/trade/H100" },
    { "venue": "phoenix", "title": "Companies in the chain", "line": "Perps on NVDA, AMD, CRWV and NBIS on Phoenix. Context only: a company's price is not a GPU-hour price.", "href": "https://phoenix.trade" }
  ],
  "credit": "Prices from Phoenix."
}
```

- `payer`, `sentence`: who pays funding, in words.
- The `x-embr-origin` response header says where the numbers came from: `live`, `cache`, `stale` or `fixture`.

### GET /v1/forecasts

Always an empty list on devnet. The forecast card is not live.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/forecasts
```

```json
[]
```

## Live events

### GET /v1/stream

Server-Sent Events: every price, trade, lock and payout as it lands on chain.

```bash
curl -sN "https://api.embr.s0nderlabs.com/v1/stream"
```

The first lines, then events as they happen. This one is a demo day's price:

```text
retry: 3000
: embr live stream

data: {"type":"fix_posted","gpu":"dH100","day":21017,"value":"4550000","status":"full","n":6,"fresh":6,"late":false,"evidenceHash":"f12794410e27636cdbef97ea3021429be16269ff42bf15e8348bbab79d8be2d0","writer":"standby","ts":1796661521,"slot":530524888,"signature":"4h4A3nRKXszofsynyvHMyNpjdpkosHwZWThSAt6TYogjPfyuDQxfk3mEK9EUZwNmpdrLUwRgFtygUgJZFxPwFt8z"}
id: 530524888:4h4A3nRKXszofsynyvHMyNpjdpkosHwZWThSAt6TYogjPfyuDQxfk3mEK9EUZwNmpdrLUwRgFtygUgJZFxPwFt8z:0
```

- Each `data:` line is one JSON event with `type`, `ts`, `slot` and `signature`. No event name is set, so a browser's `onmessage` gets them all.
- `id` is `slot:signature:n`. Pass it back as `?since=` (or the `Last-Event-ID` header) to replay what you missed.
- The server keeps the last 500 events. A `since` older than that gets a `resync` event first: fetch state again.
- `?wallet=` keeps that wallet's own events plus every public one (prices, quotes, books, new months).
- A `: ping` comment arrives every 15 seconds when nothing else does.
- Every event type and its fields: [CONTRACT.md section 6](../CONTRACT.md#6-live-events-get-v1streamwalletsince).

## Errors

Every error is JSON with an `error` code, usually a `message` sentence, and sometimes `retryAt` (unix seconds).

| Status | `error` | When |
|---|---|---|
| `400` | `BadRequest` | A missing `owner`, a `side` that is not `long` or `short`, a bad preview or faucet body |
| `401` | `BadRequest` | Pairing with a bad, stale or reused signature |
| `403` | `FaucetCapReached`, `TurnstileFailed` | The faucet's total cap is used up, or its captcha check failed |
| `404` | `NotFound` | An unknown GPU, month, approval or route, or a GPU with no price yet |
| `429` | `FaucetCooldown`, `RateLimited` | Faucet or pairing used too often; wait until `retryAt` when it is given |
| `500` | `Internal` | Something failed on the server |
| `503` | `Internal` | The faucet or pairing is off on this server |

```bash
curl -s https://api.embr.s0nderlabs.com/v1/index/A100/today
```

```json
{"error":"NotFound","message":"unknown gpu"}
```

## Learn more

- [Pair an agent](15-agents.md)
- [Program and addresses](17-program.md)
- [The daily GPU price](07-the-daily-price.md)
