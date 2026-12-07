---
slug: pro
title: Back a view or trade in Pro
description: Back the way you think a month's GPU price goes in one sentence, or trade at your own price from Pro's ticket and order book.
group: Use embr
order: 6
type: how-to
source: apps/web/src/home/Home.tsx, apps/web/src/app/Panel.tsx, apps/web/src/chip/SignSheet.tsx, apps/web/src/home/YoursPage.tsx, packages/client/src/actions.ts
checked: 2026-12-08
---

# Back a view or trade in Pro

Choose **I want to trade** to back a view, or switch to **Pro** for a ticket and order book.

> [!NOTE]
> Devnet only, test dollars (tUSD). Log in and get some first: [Lock your first month](02-first-lock.md).

## Back a view in Simple

1. Tap the pill above the sentence and choose **I want to trade**. It reads "I think January H100 gets pricier. Back 100 hours at $4.64." (illustrative)
2. Think it falls? Tap **pricier**, choose **Cheaper**.
3. Tap **Review**, then hold **Hold to buy**. The hours appear in **Yours** under **Holding**.

A view does not pay out daily. Sell it back any time before the month ends.

Illustrative: 100 hours at $4.64 cost $464. Sell them back at $5.00 and you get $500, $36 more. The most you can lose is the $464.

## Trade in Pro

Tap **Pro** at the top, then pick **Price goes up** or **Price goes down**.

- **The chart** shows the daily price, with your price as a dashed line.
- **The ticket** sets the way, month, **GPU-hours** and **Pay at most**. Turn **Pay out every day** off for a view, on for a lock. An order that waits is always a view.
- **Order book** lists buyers (**Bid**) and sellers (**Ask**). Press a seller row to use its price as **Pay at most**.

## Market or limit order

| Pay at most | What happens |
|---|---|
| Empty | **Any price on offer**: all the hours now. |
| High enough for every hour | **All of it, or nothing** |
| Meets the best seller only | **Some now, the rest waits** |
| Below every seller | **Waits in the order book**: a limit order. |

For a waiting order, tap **Review order**. The sheet reads "Buy 100 January H100 hours when someone sells at $4.50." and sets aside at most $450 (illustrative). Hold **Hold to place the order**.

## Cancel or withdraw a waiting order

Open **Yours**, then **Waiting**. A new order can take about a minute to show.

- **Cancel** returns the unfilled money and moves any filled hours to your wallet.
- **Withdraw** on a **Filled** row moves those hours to your wallet.

## The one-time seat

Your first waiting order on a market takes a seat in its Phoenix order book. It costs about 0.0022 SOL, once (devnet, measured Dec 7 2026). About 0.0015 SOL is a deposit. When a fast demo month ends, embr closes its book: waiting orders come back and the deposit is refunded. Real months stay open, so you cancel and withdraw yourself. An order that buys all its hours at once takes no seat.

## Learn more

- [Collect daily pay and close early](05-pay-and-close.md)
- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Risks and limits](10-risks-and-limits.md)
