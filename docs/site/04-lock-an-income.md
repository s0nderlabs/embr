---
slug: lock-an-income
title: Lock next month's GPU income
description: Pick I own GPUs, tap one sentence and hold to sign, so next month's GPU-hours earn one rate while the price stays inside the month's band.
group: Use embr
order: 4
type: how-to
source: apps/web/src/chip/Sentence.tsx, apps/web/src/chip/model.ts, apps/web/src/chip/SignSheet.tsx, apps/web/src/chip/parts.tsx, packages/client/src/previews.ts, packages/client/src/intents.ts
checked: 2026-12-08
---

# Lock next month's GPU income

Pick **I own GPUs**, set one sentence and hold to sign: each day then pays you more when the GPU price falls.

> [!NOTE]
> Devnet only: embr runs on Solana devnet with test dollars (tUSD).

## Before you start

You are logged in and hold test dollars. [Lock your first month](02-first-lock.md) shows how.

## Lock it

1. On the price page, tap the first pill, **I rent GPUs**, and choose **I own GPUs**. The sentence becomes "Lock my January H100 income at $4.59 for 100 hours." (illustrative)
2. Tap any value to change the month, chip, rate or hours. The line under the sentence shows what **You put in**.
3. Tap **Review**. The sheet shows **Most you can lose** and **Best case**. Fees show as **Free**.
4. Press and hold **Hold to lock**. **Locked.** appears, and the lock sits in **Yours**.

## What you put in

Each month has a cap, about double the recent price, fixed when the month is listed. An income lock pays the cap minus each day's price, so you put in the cap minus your rate.

Illustrative rate, real cap: with January H100's $9.10 cap, a $4.59 income costs $4.51 an hour. For 100 hours you put in $451.

## What is paid each day

Each day pays the cap minus that day's price, times your hours, divided by the month's days. The pay lands in your wallet by itself. [How daily pay arrives](08-locks-and-daily-pay.md#how-daily-pay-arrives) works it through, with the floor.

## The most you can gain and lose

Illustrative: 100 hours at $4.59, $451 in, January H100's real band (floor $2.25, cap $9.10).

| January's prices | Paid back to you | The lock alone |
|---|---|---|
| Average $4.20 | $490 | +$39 |
| Average $5.00 | $410 | -$41 |
| Every day $2.25 or less | $685 | +$234, the best case |
| Every day $9.10 or more | $0 | -$451, the most you can lose |

If your hours rent at the month's average, $420 or $500, you end with $459 either way. It fixes the market's rate, not your customers' prices.

On devnet, read Dec 7 2026: locking 100 January H100 hours at an income of $4.51 an hour puts in $459.00.

## Choose your own rate

In the rate's list, press a rate to make it yours. If sellers do not offer all your hours at that rate yet, the line ends **It locks when sellers offer your price.** The button then says **Hold to set it**. Cancel any time in **Yours**, under **Waiting**.

## Learn more

- [Lock next month's GPU cost](03-lock-a-cost.md)
- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Collect daily pay and close early](05-pay-and-close.md)
