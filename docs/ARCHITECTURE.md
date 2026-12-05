# embr architecture

How a cloud's posted price becomes a daily on-chain fix, and how that fix pays people. Devnet only.
Detail lives in [DESIGN.md](DESIGN.md) (program), [METHOD.md](METHOD.md) (the price),
[CRE.md](CRE.md) (Chainlink CRE), [PHOENIX.md](PHOENIX.md) (order book) and
[CONTRACT.md](CONTRACT.md) (API).

```mermaid
flowchart LR
  subgraph Clouds["Six clouds' public pricing pages"]
    P1[Verda] & P2[Nebius] & P3[Lambda] & P4[CoreWeave] & P5[Civo] & P6[Hyperstack]
  end

  subgraph Box["AWS box"]
    R["reader<br/>hourly GET, parse, sha256 of page bytes"]
    D["daily job 00:30 UTC<br/>median, status, evidence JSON"]
    K["keeper<br/>demo clock, maker, crank,<br/>intent executor"]
    S["standby poster 01:30 UTC<br/>post_fix / carry_fix if CRE missed"]
    API["API + SSE relay + faucet<br/>api.embr.s0nderlabs.com"]
    MCP["agent MCP server"]
  end

  W["evidence Worker (Cloudflare)<br/>files.embr.s0nderlabs.com<br/>write-once, x-embr-sha256"]

  subgraph CRE["Chainlink CRE workflow (CRE CLI simulate --broadcast)"]
    C1["fetch evidence + previous day"]
    C2["recompute with the method code"]
    C3["report {gpu, day, values, held_mask, evidence_hash}"]
  end
  F["Chainlink mock forwarder<br/>(devnet)"]

  subgraph Program["embr program (Solana devnet)"]
    OR["on_report<br/>checks forwarder PDA, transmitter,<br/>workflow owner + name"]
    PF["post_fix<br/>posters only"]
    G[("GpuIndex<br/>96-day ring of fixes<br/>value, status, evidence_hash")]
    SE[("Series per GPU-month<br/>floor, cap, k days applied, vault")]
    POS["Positions: daily pay<br/>claim / claim_many"]
    IN["Intents + AgentAllowance<br/>escrow in Exec PDA"]
  end

  PX[("Phoenix markets<br/>Long/tUSD, Short/tUSD")]
  UI["web app, sign check page,<br/>AI agents"]

  Clouds --> R --> D --> W
  W --> C1 --> C2 --> C3 --> F --> OR --> G
  W -. same file .-> S --> PF --> G
  G -- sync --> SE --> POS
  K -- quotes --> PX
  K -- crank --> POS
  IN -- "CPI Swap (IOC) from PDA" --> PX
  UI -- "Swap + stream_out in one tx" --> PX
  UI --> SE
  API -- reads accounts + logs --> Program
  API --> UI
  MCP -- agent_trade / request_approval --> IN
```

## The daily price path

1. **Read.** Every UTC hour the reader fetches each cloud's public pricing page once and stores the
   parsed price and the sha256 of the exact page bytes (never the page itself).
2. **Compute.** At 00:30 UTC the daily job turns yesterday's readings into one value per GPU with
   the method in METHOD.md (a cloud needs 12 OK hours to be FRESH; HELD up to 5 days; median of
   FRESH and HELD; FULL with 5+ fresh clouds, DEGRADED with 3 to 4, otherwise the day is carried).
   It publishes the evidence file to the Worker, which stores it write-once and serves its sha256.
3. **Write (primary).** At 00:45 UTC the Chainlink CRE workflow fetches the file and the previous
   day's file, recomputes every field with the same method code, refuses any mismatch, and sends a
   report through the forwarder into `on_report`. On devnet this is a CRE CLI run
   (`cre workflow simulate --broadcast`) with Chainlink's mock forwarder, not a deployed workflow
   on a live DON. The fix carries the CRE flag on-chain.
4. **Write (standby).** At 01:30 UTC, if a GPU's day is still missing, our standby key posts the
   same values with `post_fix` (or `carry_fix` when the day did not price). A Mac standby can take
   over the box's role ([ops/standby/README.md](../ops/standby/README.md)).
5. **Check.** The program takes the median itself from the posted values and sets the status from
   the fresh count, so the stored value always follows from the list. Anyone can download the
   evidence file, hash it, compare with the on-chain `evidence_hash`, and redo the median.

## The money path

- **Pairs.** `mint_pair(q)` takes q x cap C in tUSD into the series vault and mints q Long + q
  Short. `redeem_pair` reverses it. The vault always holds C per outstanding pair.
- **Daily pay.** `stream_out` burns tokens into a Position. Each day `sync` applies the day's fix
  (clamped to the band) and `claim` / `claim_many` pays what the position has earned, to its stored
  payee only. Anyone can crank it.
- **Order book.** Users trade Long and Short on Phoenix; the keeper is the market maker (mints
  pairs, posts both sides). A sentence trade is one transaction: Phoenix Swap (IOC, full fill or
  revert) plus `stream_out`.
- **Program trades.** `execute_intent`, `agent_trade` and `approve_trade` make a Phoenix Swap from
  the program's Exec PDA (no seat needed), measure the exact fill from token balances, and deliver
  tokens or a daily Position to the owner.

## Trust model, in plain words

| Part | Who you trust | What limits that trust |
|---|---|---|
| Cloud prices | The six clouds' own public pages | Only posted list prices count; the evidence file records the page hash and parse for every hour |
| Reader and daily job | Our code on our box | The code is in this repo; the evidence is public and write-once; anyone can recompute it |
| Daily fix writer | Our CRE workflow run (primary) or our standby key | The program accepts `on_report` only from the configured forwarder authority, the pinned transmitter and the configured workflow owner and name; `post_fix` only from the two registered posters. The program recomputes the median from the posted values. Every fix stores the evidence hash |
| Late or missing days | Anyone, after the grace period | `carry_fix` repeats the last value, marked CARRIED; a carried day can never be rewritten |
| Money | The embr program | Every pair is fully backed in the series vault; payouts round down, intakes round up; no liquidations; payouts only to the stored payee |
| Agents | The owner's own allowance | Budget, cap per trade, trades per day and end time are checked on-chain; above the cap the agent can only request approval |
| Order book prices | Phoenix and whoever quotes | Every program trade has a max price and needs a full fill or reverts |

So the index is **trust-minimized, not trustless**: we post it, and the evidence and on-chain hash
let anyone catch us if we post something the clouds' pages do not support. Moving from the mock
forwarder to Chainlink's Keystone forwarder on a live DON is one `set_roles` call, once Deploy
Access is enabled; that is not done in this build.

## Hosts

| Host | Runs |
|---|---|
| AWS (ap-southeast-1) | reader, daily job, standby poster, keeper, API, alert checker; the agent MCP server is being deployed there |
| Cloudflare | `files.embr.s0nderlabs.com` (evidence Worker), `embr.s0nderlabs.com`, `smoke.embr.s0nderlabs.com` |
| Mac (standby) | the CRE workflow run (launchd, 00:45 UTC), an archive of hourly readings, standby alerts, takeover scripts |
