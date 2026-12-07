---
slug: lock-a-cost
title: Lock next month's GPU cost
description: Set the month, chip and hours in one sentence, check the review, and hold to sign; the lock then pays you every day of that month.
group: Use embr
order: 3
type: how-to
source: apps/web/src/chip/Sentence.tsx, apps/web/src/chip/SignSheet.tsx, apps/web/src/chip/model.ts, apps/web/src/home/YoursPage.tsx, packages/client/src/previews.ts, programs/embr/src/instructions/trading.rs, apps/keeper/src/keeper.ts
checked: 2026-12-08
---

# Lock next month's GPU cost

Set the month, chip and hours in one sentence, check the review, then hold to sign.

> [!NOTE]
> Devnet only, test dollars. Log in and get some first: [Lock your first month](02-first-lock.md).
> These steps use **Simple**, the default. **Pro** has its own ticket and no rules: [Back a view or trade in Pro](06-pro.md).

## Set the sentence

With **I rent GPUs** above it, the sentence reads (illustrative):

```text
Lock my January H100 cost at $4.64 for 100 hours.
```

Tap a value to change it:

1. The month, when the chip has more than one open.
2. The chip: **H100**, **H200** or **B200**, each with today's price.
3. The hours: type, drag, or tap a step such as **100**.

Then tap **Review**. On a phone, each value opens in the card. Picking a month or chip returns you to the sentence; for the rest, tap **Confirm**.

## Read the review and sign

Devnet, read Dec 7 2026, 100 January H100 hours at $4.59:

| On the sheet | Amount | Why |
|---|---|---|
| **You pay now, in test dollars** | $459.00 | |
| **of it comes straight back** | $225.00 | the floor, $2.25 an hour |
| **Most you can lose** | $234.00 | every day at or under the floor |
| **Best case** | $451.00 | every day at or over the cap, $9.10 |
| **Paid out daily, about** | $7.42 | at today's $4.55 |
| **Fees** | **Free** | |
| **Deposit, comes back** | about 0.0046 SOL | your lock's account on chain |

Hold **Hold to lock** until it fills; letting go early signs nothing. **Locked.** appears, and the lock moves to **Yours**.

Each January day pays you that day's price above the floor, up to the $9.10 cap, times your hours. If it is $4.55 all 31 days, you get $455.00 back for $459.00.

> [!NOTE]
> This locks the market rate, not your own cloud bill.

## Lock at your own price

Tap the price. **The best price on offer** lists what sellers ask. Press a row to make it your price: no hour costs more.

If there are not enough hours on offer at that price, the lock waits. You set aside your price times your hours, then **Hold to set it**. embr's keeper tries it at each new daily price and locks once all your hours fit.

## Set a rule

Tap **I rent GPUs** and pick **I want a rule** (illustrative):

```text
If H100 passes $5.00, lock my January cost for 100 hours.
```

Tap the price to move it in five-cent steps. You set aside $500.00, then **Hold to set the rule**.

On the first new daily price of $5.00 or more, the keeper buys your hours at $5.00 or less. You get a daily lock and the rest back. Too few on offer? It tries again later.

## Cancel

In **Yours**, open **Waiting** and tap **Cancel** to get everything back. A waiting lock or rule unused after 30 days returns it all too.

## Learn more

- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Collect daily pay and close early](05-pay-and-close.md)
- [The daily GPU price](07-the-daily-price.md)
