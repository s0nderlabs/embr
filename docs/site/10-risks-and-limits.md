---
slug: risks-and-limits
title: Risks and limits
description: What a lock protects, where that protection stops, and what you can do about each risk on devnet today.
group: How it works
order: 10
type: explanation
source: programs/embr/src/instructions/admin.rs, programs/embr/src/instructions/index.rs, programs/embr/src/instructions/series.rs, programs/embr/src/instructions/trading.rs, apps/keeper/src/keeper.ts, ops/verify/check-deployed.sh, ops/standby/README.md
checked: 2026-12-08
---

# Risks and limits

You can never lose more than you put in, but the price, the keeper and the code rest on keys embr holds.

## Devnet only, test dollars

embr runs on Solana devnet. Every amount is tUSD, a test dollar worth $0. Use it to learn how a lock behaves.

## Not audited

The program has tests and a verified build, but no outside audit. Check the proof in [Claims you can check](14-claims.md).

## The price is posted list prices

The daily price is the median of posted on-demand list prices. H100 counts six clouds, and H200 and B200 counted five (devnet, read Dec 7 2026). Deal, reserved and spot prices are not in it. From Oct 1 to Nov 19 2026, Verda changed its H100 price on 47 of 50 days. Four other clouds never changed theirs.

Your own rate can sit far from the median. Before you size a lock, tap **Chainlink CRE** (or **Standby**, on a day the standby poster wrote) beside the chart. Compare each cloud's price with yours.

## Who writes the price, and when it is late

The Chainlink CRE workflow writes each day at 00:45 UTC. It runs as `cre workflow simulate --broadcast` through a mock forwarder on devnet, not a live Chainlink network. If it misses, a standby poster writes the day at 01:30 UTC.

If both are down, the day waits. Six hours after a day ends, anyone can carry the previous price forward. Pay for a waiting day arrives once it is written.

## The keeper

The keeper is one bot on an AWS server, with a standby Mac. It quotes the order books, sends daily pay and fills rules set with **I want a rule** once they trigger.

Every lock buys on a Phoenix order book, and the keeper supplies the depth. It quotes two prices a side, 50 hours each (H100 January, devnet, read Dec 7 2026). Need more than 100 hours? Lock them in parts as the keeper refills. An order that waits in [Pro](06-pro.md) fills only when someone sells. It is not a lock and earns no daily pay.

If the keeper stops, its quotes expire within 15 minutes, and a lock in **Simple** may find no seller. Your lock and its pay stay on chain. Paying a lock needs no embr key: any funded wallet can send every lock what it is due, and only to its owner.

```bash
bun ops/crank-anyone.ts --key <any funded keypair>
```

## The program can be upgraded

The [upgrade authority](https://explorer.solana.com/address/2i9qLGHkQ1Bgvf4iNLwp5WkcbUmRqEo3o6TFr4Jex4Ek?cluster=devnet) can replace the program and every rule on this page. It is a separate key from the admin, kept off the server. Today the program is the verified build of commit `8adba19` (devnet, read Dec 7 2026). An upgrade changes its hash: check it with the command in [Claims you can check](14-claims.md).

## The cap

Each day's price counts only between the floor and the cap. Outside that band, a lock covers you only to the edge.

Example (illustrative prices; the January H100 band is $2.25 to $9.10, devnet, read Dec 7 2026):

"Lock my January H100 cost at $4.64 for 100 hours." If every January day prints $10, renting costs $1,000 but the lock pays back only $910. You pay $90 more than your locked $464. **Best case** on the sign sheet shows the most a lock can pay back above what you put in.

## Who can do what

| Who | Can | Cannot |
|---|---|---|
| upgrade authority | replace the program | nothing in the program limits it |
| admin, `Exbhf93o...` | set price writers and the CRE identity; add a GPU; attach a month's markets; mint test dollars up to a faucet cap it also sets | rewrite a posted day; change a month's band; move money from a vault or a lock |
| price writers (CRE, standby poster, keeper) | write the next ended day, any whole-cent value from $0.10 to $1,000, unchecked against the clouds | skip or rewrite a day |
| keeper | everything anyone can; write and carry days; sign test-dollar drips | move money out of a vault; pay anyone but a lock's payee |
| anyone | pay any lock what it is due; carry a day 6 hours late; list a month; fill a triggered rule | pick a band; redirect pay |
| an agent you paired | trade inside its budget, cap per trade, trades a day and end date; ask you to approve more | touch your wallet; keep what it buys (it goes to you) |

An agent's link is its key. Anyone holding it can trade inside those limits until you tap **Disconnect**.

## Not built or not proven yet

- A Codex client for the agent link.
- Keyboard handling tested on a real phone.
- Phantom and Solflare on the live app: proven only on the separate sign check page.

## Learn more

- [Locks and daily pay](08-locks-and-daily-pay.md)
- [The daily GPU price](07-the-daily-price.md)
- [Claims you can check](14-claims.md)
