---
slug: the-daily-price
title: The daily GPU price
description: One price per GPU per UTC day, the median of on-demand list prices that clouds post, written on Solana devnet with a public evidence file anyone can check.
group: How it works
order: 7
type: explanation
source: packages/sources/src/formula.ts, apps/reader/src/standby.ts, apps/cre/embr-fix/main.ts, programs/embr/src/instructions/index.rs, crates/embr-math/src/fix.rs, apps/keeper/src/demo.ts
checked: 2026-12-08
---

# The daily GPU price

Each GPU gets one price per UTC day: the middle of the on-demand list prices that six clouds post.

## Where the numbers come from

embr reads the public pricing pages of six clouds: Verda, Nebius, Lambda, CoreWeave, Civo and Hyperstack. It takes only the posted on-demand price per GPU-hour, in US dollars. Nothing is estimated or bought from a data vendor.

| GPU | Clouds that count |
|---|---|
| H100 | all six |
| H200 | five (Lambda does not offer it) |
| B200 | five (Civo lists B200 as N/A, devnet read Dec 7 2026) |

## How one day's price is made

1. **Read every hour.** A reader fetches each page once per UTC hour. A changed page layout is refused, never guessed.
2. **One price per cloud.** A cloud with at least 12 good readings that day gets their average, rounded to the cent.
3. **The median.** Take the middle day price, or the average of the middle two. Round to the cent, half up.

Example, H100 on 2026-12-06 (devnet, read Dec 7 2026): $2.99, $3.84, $4.50, $4.59, $5.56 and $8.07. The middle two average $4.545, which rounds to $4.55. The $8.07 outlier does not pull it up. Every rule is in [the method](../METHOD.md).

![Six clouds' posted H100 prices on 2026-12-06, from $2.99 to $8.07, with the day's price at $4.55 between the middle two](img/median.svg "H100 on 2026-12-06: the middle of six posted prices.")

## When a day is posted

A day is written in the first two hours after it ends (UTC):

- **00:30 UTC:** the reader publishes that day's evidence file for each GPU.
- **00:45 UTC:** the Chainlink CRE workflow checks the file and writes the price on chain.
- **01:30 UTC:** if the CRE write has not landed, the standby poster writes the same values.

The CRE workflow wrote the first real day, 2026-12-06, for all three GPUs shortly after 00:45 UTC on Dec 7.

## The evidence file

Every GPU and day has a public file, such as `https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json`. It holds every hourly reading with the sha256 of the page bytes, each cloud's day price, the median and the status. The file's sha256 is stored on chain with that day's price.

In the app, tap **Chainlink CRE** beside the price chart. On a day the standby poster wrote, and in the **Fast demo**, it reads **Standby**. You see each cloud's price and an **Evidence** link. It opens that day's evidence page, with each cloud's day price and hourly readings.

To read a day without opening JSON, go to `https://embr.s0nderlabs.com/evidence/<day>/<GPU>`, such as `/evidence/2026-12-07/H100`. The page redoes the median and the sha256 in your browser. It links to **Open the raw file** and, for a posted day, **See it on Solana**.

## Who writes the price

On devnet the CRE workflow runs as `cre workflow simulate --broadcast` through Chainlink's mock forwarder, not a live Chainlink network. The mock forwarder checks no signatures, so embr also requires a pinned transmitter key to sign.

| Writer | Can | Cannot |
|---|---|---|
| Chainlink CRE workflow | Recompute the day from its evidence file, then write it | Skip or rewrite a day, or post anything but the median of its values |
| embr's posters (standby reader, keeper) | Write the next ended day, or carry yesterday's price | Skip or rewrite a day |
| Anyone | Carry yesterday's price once a day has been over for 6 hours (H100, H200, B200) | Post a new price |

The program does not read the evidence file. It checks each value (whole cents, $0.10 to $1,000), takes the median and stores the file's hash. embr's admin key can change who may post, including the CRE forwarder and transmitter. More in [Chainlink CRE on Solana](../CRE.md).

## Days with missing data

- A cloud with fewer than 12 good readings keeps its last day price for up to 5 days (HELD), then drops out until it reads again.
- HELD prices count in the median, not the status. Status counts fresh clouds (12 or more good readings that day): FULL with 5 or more, DEGRADED with 3 or 4.
- With fewer than 3 fresh clouds, the day is not priced. Yesterday's price is carried forward and marked CARRIED.
- A price posted more than 6 hours after its day ended is flagged LATE. A carried day carries no LATE flag.

## The fast demo index, dH100

To watch daily pay before January, the **Fast demo** uses dH100, a demo index with a day every 10 minutes. Each demo day replays a real H100 day from Oct 1 to Nov 19 2026, in a loop. embr's keeper posts it with that day's evidence hash. Demo dates run ahead: at 16:40 UTC on Dec 7 2026 (devnet), dH100 was on 2027-07-18, replaying 2026-11-10.

## Check one day yourself

In `apps/cre/embr-fix`, read the newest H100 day from devnet:

```bash
bun install
bun scripts/read-fix.ts --gpu H100 --latest
```

```text
{
  "gpu": "H100",
  "gpuIndex": "3BrNAtwJnHwzNV4Z2PARkqutjKEFBLnwJKtSFcFB7w6e",
  "demo": false,
  "day": 20794,
  "date": "2026-12-07",
  "value": 4550000,
  "usd": "4.55",
  "status": "FULL",
  "cre": true,
  "postedIso": "2026-12-08T00:45:50.000Z",
  "evidenceHash": "66212b4ad593d71a059f7839991ac53201f37bb4ec42ca76303ad86b7273c8f1",
  "evidenceUrl": "https://files.embr.s0nderlabs.com/evidence/2026-12-07/H100.json"
}
```

Then hash the file it names:

```bash
curl -s https://files.embr.s0nderlabs.com/evidence/2026-12-07/H100.json | shasum -a 256
```

```text
66212b4ad593d71a059f7839991ac53201f37bb4ec42ca76303ad86b7273c8f1  -
```

The hashes match (devnet, read Dec 8 2026); yours shows the newest day. Without the repo, `curl -s https://api.embr.s0nderlabs.com/v1/index/H100/today` gives the same facts. See that day's CRE write [on the explorer](https://explorer.solana.com/tx/3Q2wZZGPaVnH7x6H1eYhQN6K4kTgBEiaiepEjj12D2sMthSkvi86CAUG4r7pPHvhzkyrpvpeqVquFC5VmSibh3oN?cluster=devnet).

## Learn more

- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Risks and limits](10-risks-and-limits.md)
- [Claims you can check](14-claims.md)
