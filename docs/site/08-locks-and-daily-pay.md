---
slug: locks-and-daily-pay
title: Locks and daily pay
description: A lock is paid in full up front, then pays you back daily from the month's real GPU prices, so nothing can be liquidated.
group: How it works
order: 8
type: explanation
source: crates/embr-math/src/series.rs, programs/embr/src/instructions/series.rs, packages/client/src/previews.ts, apps/web/src/chip/model.ts
checked: 2026-12-08
---

# Locks and daily pay

A lock fixes one price now for a month of GPU-hours, then pays you back one day at a time from that month's real daily prices.

> [!NOTE]
> Devnet only. Every amount here is test dollars (tUSD), not real money.

## One token is one GPU-hour

Each GPU is listed one month at a time, such as H100 January 2027. One token covers one GPU-hour of that month.

| | Long | Short |
|---|---|---|
| Pays, per GPU-hour | the month's average daily price | the cap minus that average |
| In the app | **Cost lock**, for renters | **Income lock**, for GPU owners |

Each day's price counts inside a band: below the floor it counts as the floor, above the cap as the cap.

![A month of daily prices between the floor and the cap. Long is paid the month's average; Short is paid the cap minus that average](img/band.svg "Per GPU-hour: Long gets the month's average, Short gets the cap minus it.")

## Why nothing can be liquidated

Every Long and Short starts as a pair, and making a pair costs the cap. For H100 January that is $9.10. The money stays in the month's vault on chain.

Whatever happens, the two halves pay out the cap between them, never more. So every payout is already funded. There is no borrowing, no margin call and no liquidation. Nobody can owe more than they put in.

The halves trade on Phoenix order books, where renters buy Longs and owners buy Shorts.

## How the floor and cap are set

The band is fixed when a month is listed and never changes. The rule (`crates/embr-math/src/series.rs`):

1. Take the five daily prices right before the 1st of the month before the listed month. For February 2027, that is Dec 27 to 31.
2. The floor is half their average, rounded down to $0.05.
3. The cap is twice their average, rounded up to $0.05.

The rounding only widens the band. The on-chain daily price started on Dec 6 2026, so January's five days (Nov 26 to 30) are not on chain. January is seeded instead: it uses Dec 6's price five times.

| January 2027 | Dec 6 price | Floor | Cap |
|---|---|---|---|
| H100 | $4.55 | $2.25 | $9.10 |
| H200 | $5.40 | $2.70 | $10.80 |
| B200 | $8.50 | $4.25 | $17.00 |

Devnet, read Dec 7 2026. [Verify H100 January on chain](https://explorer.solana.com/address/Fo4mhTvmEqtYktk1i3g4yHNmkBHj2BTmE4MowGXbEJ1h?cluster=devnet). The formulas are in [the program design](../DESIGN.md).

## One example, two people

The prices $4.64 and $4.59 are illustrative; the floor and cap are real.

- A renter says "Lock my January H100 cost at $4.64 for 100 hours." They pay $464.
- An owner says "Lock my January H100 income at $4.59 for 100 hours." They pay $451 ($9.10 minus $4.59, times 100).

| January averages | Renter, $464 in | Owner, $451 in |
|---|---|---|
| $5.00, prices rose | $500 back, +$36 | $410 back, -$41 |
| $4.20, prices fell | $420 back, -$44 | $490 back, +$39 |

At $5.00, 100 rented hours cost $36 more than $464, and the lock pays $36 extra. At $4.20, 100 hours earn $39 less than the $459 you locked, and the lock pays $39 extra. It follows the market's price, not your own bill.

## The most you can lose

The app shows **Most you can lose** before you sign.

- **Renter: $239.** Every January day prints at or under the $2.25 floor, so $225 comes back.
- **Owner: $451, all of it.** Every January day prints at or over the $9.10 cap. That is also the month your GPUs earn the most rent.

## How daily pay arrives

![You pay once at your locked price, then each day of the month pays its share: days paid so far in blue, days to come in grey](img/daily-pay.svg "You pay once. Then each day pays its share.")

Each day pays once its price is posted, a little after the UTC day ends. A keeper bot sends the pay to your wallet.

- **Renter:** the floor comes back the moment you lock, $225 of the $464. Each day then pays 100 times (that day's price minus $2.25), divided by 31. A day at $4.60 pays about $7.58.
- **Owner:** nothing comes back at once. Each day pays 100 times ($9.10 minus that day's price), divided by 31. A day at $4.60 pays about $14.51.

Over 31 days this adds up to the table above. **Yours** shows what each lock has **paid so far**. Before the month ends, **Sell back** returns a lock to the market.

If no price is posted for a day, anyone can carry the last posted price forward, 6 hours after the day ends.

## When the month ends

Once January 31 has a price, posted or carried, the month is final. The keeper then sends the last day's pay and closes the lock.

## Learn more

- [The daily GPU price](07-the-daily-price.md)
- [Collect daily pay and close early](05-pay-and-close.md)
- [Risks and limits](10-risks-and-limits.md)
