---
slug: judges
title: For judges
description: Lock a month in three minutes, check a daily price on chain in 30 seconds, then let an agent trade from Claude.
group: For judges
order: 11
type: tutorial
source: apps/web/src/guide/Guide.tsx, apps/web/src/wallet/ConnectSheet.tsx, apps/web/src/chip/SignSheet.tsx, apps/web/src/home/YoursPage.tsx, apps/web/src/home/AgentConnect.tsx, apps/agent/src/tools.ts, .github/workflows/ci.yml, ops/addresses.devnet.json
checked: 2026-12-08
---

# For judges

In about five minutes you lock a month, check a daily price on chain and let an agent trade.

> [!NOTE]
> Devnet only. Every dollar is a test dollar (tUSD) with no value. It is an unaudited hackathon build.

Short on time? Watch the 46-second [pitch film](https://www.youtube.com/watch?v=efL01sNokkg) first. The 4-minute [technical walkthrough](https://www.youtube.com/watch?v=8DKE9u1FLds) shows the price, a lock, an agent trade and the code.

## 1. Try it (three minutes)

1. Open https://embr.s0nderlabs.com. If the welcome sheet opens, tap **Skip, I will explore**.
2. Tap **Log in** (on a phone, it sits in **Yours**). Pick **Google or email**: no wallet needed.
3. In the wallet sheet, tap **Get test dollars**: 10,000 tUSD and 0.02 devnet SOL, once a day (devnet, read Dec 7 2026). If the sheet closed, open **Yours** and tap your address (on a phone, tap **Wallet** under your balance).
4. Tap **Fast demo**. Its days last 10 minutes, so a payout arrives while you watch.
5. Tap **Review**, read **Before you sign**, then press and hold **Hold to lock**.

**You should see** **Locked.** and a **See it** link to Solana Explorer.

6. Open **Yours**. **Holding** lists your lock. After the next demo day, **History** shows a "Paid ..." line.

Without **Fast demo**, you lock real January 2027 hours (illustrative: "Lock my January H100 cost at $4.64 for 100 hours."). Step by step: [Lock your first month](02-first-lock.md).

## 2. Check it on chain (30 seconds)

This reads the newest H100 daily price, then hashes its evidence file. You need `curl` and `jq`.

```bash
curl -s https://api.embr.s0nderlabs.com/v1/index/H100/today | jq -c '{date, value, writer, signature, evidenceHash}'
curl -s "$(curl -s https://api.embr.s0nderlabs.com/v1/index/H100/today | jq -r .evidenceUrl)" | shasum -a 256
```

```text
{"date":"2026-12-07","value":"4550000","writer":"cre","signature":"3Q2wZZGPaVnH7x6H1eYhQN6K4kTgBEiaiepEjj12D2sMthSkvi86CAUG4r7pPHvhzkyrpvpeqVquFC5VmSibh3oN","evidenceHash":"66212b4ad593d71a059f7839991ac53201f37bb4ec42ca76303ad86b7273c8f1"}
66212b4ad593d71a059f7839991ac53201f37bb4ec42ca76303ad86b7273c8f1  -
```

Devnet, read Dec 8 2026. Your run may show a newer day.

- `value` is in millionths of a dollar: $4.55 for an H100 hour.
- `writer` `cre` means the Chainlink CRE workflow posted it.
- The file's hash equals `evidenceHash`. The file lists every hourly cloud reading ([METHOD.md](../METHOD.md) shows how to redo the median).
- [Open the signature on Solana Explorer](https://explorer.solana.com/tx/3Q2wZZGPaVnH7x6H1eYhQN6K4kTgBEiaiepEjj12D2sMthSkvi86CAUG4r7pPHvhzkyrpvpeqVquFC5VmSibh3oN?cluster=devnet): the `on_report` call that wrote the price. Its data holds the same hash.
- No terminal? In the app, tap the **Chainlink CRE** mark beside the chart, then **Evidence**. It opens `/evidence/<day>/<chip>`, for example [/evidence/2026-12-07/H100](https://embr.s0nderlabs.com/evidence/2026-12-07/H100). It shows each cloud's price and redoes the median and the sha256 in your browser. It links to the raw file and the Solana transaction.

## 3. Try the agent in Claude

1. In **Yours**, open **Agent**, tap **Connect an agent**, then **Connect**. Your wallet signs a message, no transaction.
2. Under **Its link, shown once**, tap **Copy**. Whoever holds the link is your agent, so keep it private.
3. Set **Budget**, **Most per trade**, **Trades a day** and **Runs for**. Hold **Hold to fund the agent**.
4. In the Claude app, add a custom connector and paste the link.
5. Ask "What is today's H100 price?" or ask it to lock a few January H100 hours (illustrative).

**You should see** the price, or a trade signature. Past your limits, it returns an approval link: open it and hold **Hold to approve**.

## What is real and what is demo

| Part | Status |
|---|---|
| Daily H100, H200, B200 prices | Real, one per UTC day since Dec 6 2026. First day: H100 $4.55 (6 clouds), H200 $5.40 (5), B200 $8.50 (5) |
| Who posts them | A Chainlink CRE workflow, run as `cre workflow simulate --broadcast` with a mock forwarder. Not a live DON. A standby poster covers misses |
| January 2027 for H100, H200, B200 | Real and listed, paying from Jan 1. H100: floor $2.25, cap $9.10 (devnet, read Dec 7 2026) |
| `dH100`, the **Fast demo** | Demo, labelled. 10-minute days that replay real H100 history in a loop |
| tUSD, locks, daily pay, Phoenix books | Real on devnet, test dollars only |

## Results

**Live test.** On Dec 7 2026, a full run on https://embr.s0nderlabs.com with an email login passed 26 checks.

**Tests.** In the suites below, 589 pass, 0 fail, 7 skipped (run Dec 7 2026):

| Suite | Command | Passing |
|---|---|---|
| Program, in LiteSVM | `cargo test -p embr` | 50 (25 check that a guard refuses) |
| Forecast resolver | `cargo test -p embr-resolve` | 13 |
| Payout math | `cargo test -p embr-math` | 14 |
| Python reference model | `python3 -m unittest discover -s tools/model` | 9 |
| TypeScript, 11 packages | `bun test` in each | 503 |

**CI.** GitHub Actions runs type-checks and most suites on every push to `main` and every pull request. A push to `main` deploys the app. The program suite runs locally. Every run after the first has passed (14 of 15, read Dec 8 2026).

## Where to look in the code

- [`programs/embr/src/`](../../programs/embr/src/): the program: locks, daily pay, rules, agents, `on_report`.
- [`programs/embr/tests/test_failures.rs`](../../programs/embr/tests/test_failures.rs): guards that must refuse.
- [`crates/embr-math/`](../../crates/embr-math/): the month's payout math.
- [`apps/cre/embr-fix/`](../../apps/cre/embr-fix/): the CRE workflow that posts the daily price.
- [`packages/sources/`](../../packages/sources/): price readers, median, evidence files.
- [`apps/reader/`](../../apps/reader/), [`apps/keeper/`](../../apps/keeper/): hourly reads, standby poster, daily pay, book quotes, demo clock.
- [`apps/api/`](../../apps/api/), [`apps/agent/`](../../apps/agent/), [`packages/client/`](../../packages/client/): the API, the agents' MCP server, transactions.
- [`apps/web/`](../../apps/web/): the app, with the sentence in [`Sentence.tsx`](../../apps/web/src/chip/Sentence.tsx).

Every transaction: [TX-LINKS.md](../TX-LINKS.md).

## Learn more

- [Claims you can check](14-claims.md)
- [Pair an agent](15-agents.md)
- [Built Dec 1 to 9](13-built-dec-1-9.md)
