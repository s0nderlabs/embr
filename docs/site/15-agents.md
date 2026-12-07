---
slug: agents
title: Pair an agent
description: Connect an AI agent from Yours, give it a budget and limits, and it locks and trades for you inside them.
group: For builders and agents
order: 15
type: how-to
source: apps/web/src/home/AgentConnect.tsx, apps/web/src/home/AgentAsk.tsx, apps/web/src/screens/Yours.tsx, apps/agent/src/mcp.ts, apps/agent/src/tools.ts, apps/agent/src/rules.ts, programs/embr/src/instructions/trading.rs
checked: 2026-12-08
---

# Pair an agent

Connect an agent in **Yours**, give it a budget, and it trades inside your limits.

> [!NOTE]
> Devnet only, test dollars. Your wallet needs at least the budget in test dollars.

## Connect and set limits

1. In **Yours**, open **Agent**. Tap **Connect an agent**.
2. Tap **Connect** and sign a short message. Nothing is spent.
3. Under **Its link, shown once**, tap **Copy**. embr does not keep it, so it is gone once the agent is funded.
4. Pick the limits:

   | Choice | Options |
   |---|---|
   | **Budget** | $100, $250, $500 |
   | **Most per trade** | $25, $50, $100 |
   | **Trades a day** | 3, 5, 10 |
   | **Runs for** | 1 day, 7 days, 30 days |

5. Hold **Hold to fund the agent**. The program sets the budget aside for the agent. You see **Your agent is ready.**

The program checks every limit on chain. What the agent buys is yours, and it cannot take money out.

## Add the link

The link is the key: whoever has it is your agent.

```text
https://api.embr.s0nderlabs.com/mcp/<your-link>
```

It is hosted MCP over streamable HTTP. In Claude Code:

```bash
claude mcp add --transport http embr https://api.embr.s0nderlabs.com/mcp/<your-link>
```

In the Claude app, add a custom connector (**Add custom connector**) and paste the link. Both are tested.

## What the agent can do

| Tool | Gives the agent |
|---|---|
| `get_price` | Today's price for H100, H200, B200 or demo dH100, and a 30-day summary |
| `get_markets` | Open months: floor, cap, best offers, what one hour costs now |
| `my_pocket` | Budget left, limits, trades today, end time, waiting requests |
| `trade` | Buys Long (a cost) or Short (an income), as a daily lock or tokens |
| `list_positions` | Your daily locks and Long or Short tokens |

## Approve a trade above the limit

Illustrative: **Budget** $500, **Most per trade** $50. You ask your agent:

```text
Lock my January H100 cost at $4.64 for 100 hours.
```

That could cost up to $464, over $50, so it buys nothing and answers `needs_approval` with a link:

```text
https://embr.s0nderlabs.com/approve/<id>
```

Ask for ten hours, about $46, and it buys alone. It also asks once **Trades a day** is used up.

Open the link, or tap **Review** on the request under **Agent**. Check **At most**, then hold **Hold to approve**.

It pays from the agent's budget, not your wallet. There is no decline: tap **Not now** and the request runs out within a day of the ask.

## Disconnect

Under **Agent**, tap **Disconnect** on its card, then **Disconnect** again. What it bought stays yours. Its unspent budget returns to your wallet.

## Learn more

- [API](16-api.md)
- [Program and addresses](17-program.md)
- [Locks and daily pay](08-locks-and-daily-pay.md)
