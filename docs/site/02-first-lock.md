---
slug: first-lock
title: Lock your first month
description: Log in, get test dollars, lock 100 H100 hours on the fast demo and watch a day pay out.
group: Start
order: 2
type: tutorial
source: apps/web/src/wallet/ConnectSheet.tsx, apps/web/src/wallet/LiveWallet.tsx, apps/web/src/home/Home.tsx, apps/web/src/chip/Sentence.tsx, apps/web/src/chip/SignSheet.tsx, apps/web/src/chip/HoldButton.tsx, apps/web/src/home/YoursPage.tsx, apps/web/src/lib/act.ts, apps/keeper/src/keeper.ts
checked: 2026-12-08
---

# Lock your first month

You log in, get test dollars, lock 100 H100 hours on the fast demo and see a day's pay arrive.

> [!NOTE]
> embr runs on Solana devnet. Everything uses test dollars (tUSD), not real money.

**What you need:** a browser and a Google account or an email address. One demo day lasts 10 minutes, so allow a little more than that.

## 1. Log in

Open https://embr.s0nderlabs.com and tap **Skip, I will explore** on the welcome sheet. Tap **Log in** at the top (on a phone, **Yours** in the dock, then **Log in**). Pick **Google or email** and finish with Google or an emailed code. A Solana wallet is made for you.

Phantom and Solflare are listed too, but are untested on the live app.

**You should see** your balance, $0.00, where **Log in** was (on a phone, in **Yours**).

## 2. Get test dollars

Open **Yours** from the dock. On a computer, tap your short address at the top; on a phone, tap **Wallet** under your balance. Then tap **Get test dollars**.

**You should see** "$10,000 test dollars are on their way." **Test dollars** then reads $10,000.00, with a little SOL for fees.

## 3. Switch on the fast demo

Tap the embr mark at the top, then **Fast demo**. On a computer it sits beside **Paid out daily**; on a phone, above the price chart.

**You should see** the chip pill read **H100 demo** and **Paid out every 10 minutes**. Prices replay real H100 history.

## 4. Check the sentence

The first pill should read **I rent GPUs**; if not, tap it to change it. Keep 100 hours. The sentence has this shape (illustrative numbers):

```text
Lock my January H100 cost at $4.64 for 100 hours.
```

On the demo, the month is the demo's running month.

**You should see** **You put in** and a dollar amount under the sentence.

## 5. Review

Tap **Review**. The **Before you sign** sheet repeats the sentence. It lists **Most you can lose**, **Best case**, **Fees** and **Deposit, comes back** (a little SOL).

Devnet, read Dec 7 2026: **You pay now, in test dollars** read $446.00, and "$346.26 of it comes straight back." **Most you can lose** was −$99.74. Your figures will differ: the demo month moves on every 10 minutes, and more comes straight back each day.

## 6. Hold to sign

Press and hold **Hold to lock** until it fills. Letting go early does nothing. On a keyboard, press Enter. With Google or email, no other window opens.

**You should see** **Locked.** and "It sits in Yours now and pays out every day of the month."

## 7. Find it in Yours

Tap **Done**, then **Yours**. Under **Holding**, your row reads H100 demo, **Cost lock** and 100 GPU-hours.

**You should see** **paid so far** with an amount, and "next day in" with a countdown.

## 8. Wait one demo day

When the countdown ends, the day's price is posted and embr's keeper pays each open lock. You press nothing: a daily lock has no **Collect** button.

**You should see** **paid so far** go up, your balance rise, and a **History** row starting "Paid".

You have locked a month of GPU hours on devnet and been paid for a day.

## Check it on chain

Tap **See it** on the **Locked.** sheet or in **History**. Solana Explorer opens on devnet. In the logs, Phoenix's `Swap` buys the hours, then embr's `StreamOut` starts the daily pay. A payout's **See it** opens the keeper's `ClaimMany`.

## If it fails

| What you see | What to do |
|---|---|
| `You already got test dollars today. Next one ...` | Wait until the time it gives. |
| "Only ... hours are on offer", **Review** grey | Tap the hours pill and choose fewer. |
| `You do not have enough test dollars for this.` | Get test dollars, or lock fewer hours. |
| `The price moved up before this could sign. Have another look.` | Read the new numbers and hold again. |
| `You closed the wallet before signing. Nothing happened.` | Hold again and approve. |
| `The network did not answer in time. Check Yours before trying again.` | Look under **Holding** first, so you never lock twice. |
| You hold and nothing happens | A new demo day was loading. Hold again. |

Next: [Lock next month's GPU cost](03-lock-a-cost.md).

## Learn more

- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Collect daily pay and close early](05-pay-and-close.md)
- [Risks and limits](10-risks-and-limits.md)
