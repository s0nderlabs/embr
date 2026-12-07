---
slug: pay-and-close
title: Collect daily pay and close early
description: Watch daily pay arrive in Yours, sell back a lock before its month ends, and cancel or withdraw what is waiting.
group: Use embr
order: 5
type: how-to
source: apps/web/src/home/YoursPage.tsx, apps/web/src/screens/Yours.tsx, packages/client/src/actions.ts, programs/embr/src/instructions/series.rs
checked: 2026-12-08
---

# Collect daily pay and close early

Open **Yours**: daily pay lands in your wallet by itself, and **Sell back** ends a lock early.

> [!NOTE]
> Devnet only. Every amount is in test dollars (tUSD).

## What Yours shows

The top holds **Paid by your open locks**, **To collect** and **Your views, if sold now**. In **Holding**, each lock shows **Cost lock** or **Income lock**, its hours and what it has **paid so far**. Its bar reads **Starts** and the first day's date, **Day** and a count such as "Day 3 of 31", or **Month over**.

## Get your daily pay

1. Wait for the daily price. Once it is posted, embr's keeper pays each lock its share of that day.
2. Open **History** to see it: "Paid $0.15 on H100 demo Jun 2027" (devnet, read Dec 7 2026).
3. A January lock pays nothing before January. For pay today, switch on **Fast demo**: its days last 10 minutes.

**To collect** usually reads **Nothing waiting**. If it shows an amount, tap **Collect** to take it all in one transaction.

## Close a lock early

1. In **Holding**, tap the lock. The **Sell back** sheet opens.
2. Read the large figure: what comes back to you now.
3. Tap **Sell back**. The sheet is your confirmation.

One transaction pays back what the lock has paid you, then sells its hours at the best prices on offer.

Example (illustrative): you hold "Lock my January H100 cost at $4.64 for 100 hours." Ten days in, it has paid you $150. The hours sell for $460. You pay back $150, so $310 lands in your wallet. In all, the lock brought you $460: $150 in daily pay, then $310 now.

The payback leaves your wallet first. If it is short, the sheet names the test dollars needed "for a moment. It comes straight back."

You can sell back any time until the month's last day is posted. At month end, the last day pays and the lock closes.

## Cancel or withdraw what is waiting

**Waiting** appears only when something waits.

Rows read like these (illustrative numbers):

| Row | What it is | Tap |
|---|---|---|
| "H100 at $4.64 or better" | A lock waiting for your price | **Cancel**: money set aside returns |
| "If H100 goes above $4.80" | An "If..." rule | **Cancel**: money set aside returns |
| "Buy 100 GPU-hours of H100 at $4.50" | A Pro order in the book | **Cancel**: its money returns |
| "Filled: 5 GPU-hours" | Hours an order bought | **Withdraw**: they move to your wallet |

A waiting lock whose month is over reads **Month over. Cancel to get it back**.

## Check it on chain

**History** lists your wallet's 8 newest entries. Tap **See it** to open one on Solana Explorer (devnet).

## Learn more

- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Back a view or trade in Pro](06-pro.md)
- [Risks and limits](10-risks-and-limits.md)
