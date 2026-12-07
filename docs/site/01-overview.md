---
slug: overview
title: embr
nav: Overview
description: Trade what AI runs on.
group: Start
order: 1
type: overview
source: apps/web/src/guide/Guide.tsx, apps/web/src/chip/model.ts, apps/web/src/home/Home.tsx, crates/embr-math/src/series.rs
checked: 2026-12-08
---

# embr

embr lets you lock next month's hourly price of the GPUs that AI runs on, by tapping one plain sentence.

## What do you want to do?

- **I rent GPUs**: [Lock next month's GPU cost](03-lock-a-cost.md) so your bill stops moving.
- **I own GPUs**: [Lock next month's GPU income](04-lock-an-income.md) so your rent income holds.
- **I want to trade**: [Back a view or trade in Pro](06-pro.md) on the order book.
- Build with agents? [Pair an agent](15-agents.md) to lock inside a budget you set, or read the [API](16-api.md).

## How it works in three steps

![The sentence Lock my January H100 cost at $4.64 for 100 hours, with a label under each pill: the month, the chip, your price per hour, how many hours](img/sentence.svg "Each pill is one choice. Tap it to change it.")

1. **Tap a sentence.** Tap a pill to change the month, the chip or the hours. Tap **Review**, then **Hold to lock**.
2. **The daily price.** Once a day, embr takes the median of the hourly prices clouds post for an H100, H200 or B200.
3. **Daily pay to month end.** Pay one price now. Each day of the month then pays its share, set by that day's price.

## An example

Illustrative numbers:

- Renter: "Lock my January H100 cost at $4.64 for 100 hours."
- Owner: "Lock my January H100 income at $4.59 for 100 hours."

| 100 hours | You put in | Month averages $5.00 | Month averages $4.20 |
|---|---|---|---|
| Renter, cost at $4.64 | $464 | $500 back (+$36) | $420 back (-$44) |
| Owner, income at $4.59 | $451 | $410 back (-$41) | $490 back (+$39) |

The lock's gain or loss offsets the change in your bill or income. If your bill or income follows the daily price, the renter ends at $464 and the owner at $459, either way.

Owners put in the month's cap minus their rate, per hour. Here that is the January H100 cap, $9.10 (devnet, read Dec 7 2026).

## What keeps your money safe

- **Fully backed.** The most a lock can pay out is set aside before you buy it.
- **No liquidations.** There is no margin, so you never owe more than you put in.

[Risks and limits](10-risks-and-limits.md) says where this protection stops.

## Devnet only, test dollars

> [!NOTE]
> embr runs on Solana devnet. Every dollar in it is a test dollar (tUSD) with no value. It is an unaudited hackathon build.

Open embr at https://embr.s0nderlabs.com. In your wallet sheet, **Get test dollars** hands out 10,000 test dollars once a day (devnet, read Dec 7 2026). On the real chips, the first month starts Jan 1 2027. The **Fast demo** runs a day every 10 minutes, so you can watch daily pay arrive.

## Learn more

- [Lock your first month](02-first-lock.md)
- [The daily GPU price](07-the-daily-price.md)
- [Locks and daily pay](08-locks-and-daily-pay.md)
