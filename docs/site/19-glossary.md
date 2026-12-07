---
slug: glossary
title: Glossary
description: The words embr uses, in one line each, with a link to the page that explains them.
group: For builders and agents
order: 19
type: reference
source: apps/web/src/chip/model.ts, apps/web/src/home/YoursPage.tsx, apps/web/src/app/Panel.tsx, apps/web/src/home/AgentConnect.tsx, packages/sources/src/formula.ts, programs/embr/src/constants.rs, programs/embr/src/instructions/series.rs, programs/embr-resolve/src/lib.rs
checked: 2026-12-08
---

# Glossary

This page defines the words embr uses in one line each, with a link to the page that explains them.

Words in bold are labels you see in the app, spelled as the app spells them.

## The daily price

| Term | Meaning |
|---|---|
| GPU, H100, H200, B200 | A GPU is the chip AI models train and run on. H100, H200 and B200 are the three NVIDIA chips embr prices ([The daily GPU price](07-the-daily-price.md#where-the-numbers-come-from)). |
| GPU-hour | One GPU rented for one hour. Every price, size and token in embr counts in GPU-hours ([Locks and daily pay](08-locks-and-daily-pay.md)). |
| cloud list price | The on-demand price per GPU-hour, in US dollars, that a cloud posts on its own pricing page. It is the only input to the daily price ([The daily GPU price](07-the-daily-price.md)). |
| median | The middle value once the clouds' day prices are sorted. With an even count, it is the average of the middle two. One far-off cloud cannot pull it far ([The daily GPU price](07-the-daily-price.md#how-one-days-price-is-made)). |
| daily price, index | One price per GPU per UTC day: the median of what the clouds post. H100 counts six clouds; H200 and B200 count five. The code calls each GPU's run of days its index ([The daily GPU price](07-the-daily-price.md)). |
| fix | The code's word for one posted day: the price, its status and the evidence file's hash, stored on chain. Each GPU keeps its last 96 days ([The daily GPU price](07-the-daily-price.md#who-writes-the-price)). |
| evidence file | The public file behind one GPU and day, such as `https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json`. It holds every hourly reading with its page hash, each cloud's day price and the median. The app's **Evidence** link opens it ([The daily GPU price](07-the-daily-price.md#the-evidence-file)). |
| FULL, DEGRADED | A day's status, by how many clouds read cleanly that day: FULL with 5 or more, DEGRADED with 3 or 4 ([The daily GPU price](07-the-daily-price.md#days-with-missing-data)). |
| held cloud (HELD) | A cloud with fewer than 12 good hourly readings in a day. Its last day price still counts in the median, for up to 5 days ([The daily GPU price](07-the-daily-price.md#days-with-missing-data)). |
| carried day (CARRIED) | A day with fewer than 3 clouds read cleanly, or one nobody posted. It repeats the day before's price. Anyone can carry a day 6 hours after it ends (5 minutes on the dH100 demo) ([The daily GPU price](07-the-daily-price.md#days-with-missing-data)). |
| LATE | A mark on a price written more than 6 hours after its day ended (5 minutes on the dH100 demo) ([The daily GPU price](07-the-daily-price.md#days-with-missing-data)). |
| Chainlink CRE | The Chainlink workflow that recomputes each evidence file and writes the price on chain at 00:45 UTC. On devnet it runs as `cre workflow simulate --broadcast` with Chainlink's mock forwarder, not a live Chainlink network ([The daily GPU price](07-the-daily-price.md#who-writes-the-price)). |
| standby poster | embr's own price reader. If the CRE write has not landed by 01:30 UTC, it posts the same values or carries the day ([The daily GPU price](07-the-daily-price.md#when-a-day-is-posted)). |
| keeper | embr's bot on a server. It quotes both sides of each month's order books, sends daily pay, fills triggered rules and posts the demo days ([Risks and limits](10-risks-and-limits.md#the-keeper)). |

## Months and tokens

| Term | Meaning |
|---|---|
| month, series | One GPU's month of trading, such as H100 January 2027. On chain it is a series account with its own vault, floor and cap. Listed today: January 2027 for H100, H200 and B200, plus demo months (devnet, read Dec 7 2026) ([Locks and daily pay](08-locks-and-daily-pay.md)). |
| token | One token pays out for one GPU-hour of a month. Each month has two kinds, a Long and a Short, such as `H100JAN27L` and `H100JAN27S` ([Locks and daily pay](08-locks-and-daily-pay.md#one-token-is-one-gpu-hour)). |
| Long | The token that pays the month's average daily price, kept inside the band. A **Cost lock** holds Longs ([Locks and daily pay](08-locks-and-daily-pay.md#one-token-is-one-gpu-hour)). |
| Short | The token that pays the cap minus that average. An **Income lock** holds Shorts ([Locks and daily pay](08-locks-and-daily-pay.md#one-token-is-one-gpu-hour)). |
| pair | One Long and one Short, made together for the cap. Between them they always pay out the cap, so every payout is funded up front ([Locks and daily pay](08-locks-and-daily-pay.md#why-nothing-can-be-liquidated)). |
| band | The range a month's daily prices count in, from the floor to the cap. It is set from five reference days when the month is listed, and never changes ([Locks and daily pay](08-locks-and-daily-pay.md#how-the-floor-and-cap-are-set)). |
| floor | The bottom of the band: half the reference average, rounded down to $0.05. A day priced below it counts as the floor. H100 January 2027: $2.25 (devnet, read Dec 7 2026) ([Locks and daily pay](08-locks-and-daily-pay.md#how-the-floor-and-cap-are-set)). |
| cap | The top of the band: twice the reference average, rounded up to $0.05. A day priced above it counts as the cap. It is also what one pair costs. H100 January 2027: $9.10 (devnet, read Dec 7 2026) ([Locks and daily pay](08-locks-and-daily-pay.md#how-the-floor-and-cap-are-set)). |
| SEEDED | A band made from the GPU's first posted price, counted five times, because the five reference days do not exist. All three January 2027 months are SEEDED from Dec 6's price ([Locks and daily pay](08-locks-and-daily-pay.md#how-the-floor-and-cap-are-set)). |
| RULE, STALE | The other two band grades. RULE uses five real reference days. STALE is the same, with a carried day among the five ([Locks and daily pay](08-locks-and-daily-pay.md#how-the-floor-and-cap-are-set)). |
| market price | What an hour of a month sells for on its order book right now. It is the price in a cost sentence, and it can differ from today's daily price. An income sentence shows the cap minus the Short's price ([Lock next month's GPU cost](03-lock-a-cost.md)). |

## Locking and trading

| Term | Meaning |
|---|---|
| lock | Paying one price now for a month of GPU-hours, then getting each day's price back. It is fully backed, so nothing can be liquidated ([Locks and daily pay](08-locks-and-daily-pay.md)). |
| **Cost lock** | A renter's lock, chosen with **I rent GPUs**: "Lock my January H100 cost at $4.64 for 100 hours." (illustrative) ([Lock next month's GPU cost](03-lock-a-cost.md)) |
| **Income lock** | A GPU owner's lock, chosen with **I own GPUs**: "Lock my January H100 income at $4.59 for 100 hours." (illustrative). The $4.59 is the cap minus the Short's price ([Lock next month's GPU income](04-lock-an-income.md)). |
| daily pay | What a lock pays once each day's price is posted. The keeper sends it to your wallet, and **Yours** shows it as **paid so far** ([Collect daily pay and close early](05-pay-and-close.md#get-your-daily-pay)). |
| **Collect** | Takes pay a lock has earned that nobody sent you yet, in one transaction. **To collect** shows the amount; it usually reads **Nothing waiting** ([Collect daily pay and close early](05-pay-and-close.md#get-your-daily-pay)). |
| **Sell back** (close, exit) | Ends a lock before its month ends. It hands back what the lock paid you so far, then sells its hours at the best prices on offer. At month end a lock closes by itself ([Collect daily pay and close early](05-pay-and-close.md#close-a-lock-early)). |
| view | Hours you hold because you think the price goes one way, chosen with **I want to trade**. A view has no daily pay: it is worth what it sells for. "I think January H100 gets pricier. Back 100 hours at $4.64." (illustrative) ([Back a view or trade in Pro](06-pro.md#back-a-view-in-simple)) |
| rule (intent) | A cost lock that waits for the daily price to pass a level you pick, chosen with **I want a rule**. Its money is set aside, and anything not used in 30 days comes back. The code calls it an intent ([Lock next month's GPU cost](03-lock-a-cost.md#set-a-rule)). |
| waiting lock | A lock at a price of your own that nobody sells at yet. It waits as "H100 at $4.64 or better" and locks when your hours can be had at that price ([Lock next month's GPU cost](03-lock-a-cost.md#lock-at-your-own-price)). |
| **Simple** | The sentence: tap a word to change it, tap **Review**, then hold to sign ([Lock your first month](02-first-lock.md)). |
| **Pro** | A ticket beside the price chart and the **Order book**. You pick **Price goes up** or **Price goes down**, the **GPU-hours** and **Pay at most** ([Back a view or trade in Pro](06-pro.md#trade-in-pro)). |
| limit order | A Pro order whose **Pay at most** is below what sellers ask. It reads **Waits in the order book** and can fill in parts ([Back a view or trade in Pro](06-pro.md#market-or-limit-order)). |
| **Waiting** | The tab in **Yours** for what has not filled: waiting locks, rules, Pro orders and **Filled** hours or dollars to **Withdraw**. It shows only when something waits ([Collect daily pay and close early](05-pay-and-close.md#cancel-or-withdraw-what-is-waiting)). |
| seat | A wallet's place on one Phoenix market, needed to leave an order there. It costs about 0.0022 SOL, once per market (devnet, measured Dec 7 2026). About 0.0015 SOL of that is a deposit that comes back ([Back a view or trade in Pro](06-pro.md#the-one-time-seat)). |
| CPI | Cross-program invocation: one Solana program calling another. embr's program calls Phoenix this way for rules and agent trades ([Why Solana](12-why-solana.md#order-books-a-program-can-trade-on)). |
| Phoenix | Phoenix Legacy, the Solana order-book program `PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY`. Longs and Shorts trade there against tUSD ([Program and addresses](17-program.md)). |
| order book | The offers to buy (**Bid**) and sell (**Ask**) on one Phoenix market. Each month has two books: one for its Long, one for its Short ([Back a view or trade in Pro](06-pro.md#trade-in-pro)). |
| **Fast demo** (dH100) | Switches the app to dH100, a demo index with a day every 10 minutes. It replays real H100 days from Oct 1 to Nov 19 2026, in a loop. The app names it **H100 demo** ([Lock your first month](02-first-lock.md#3-switch-on-the-fast-demo)). |

## Your account and the app

| Term | Meaning |
|---|---|
| **Yours** | Your place in the app: your balance, then **Holding**, **Waiting**, **Agent** and **History** ([Collect daily pay and close early](05-pay-and-close.md#what-yours-shows)). |
| devnet | Solana's public test network. embr runs only there, and nothing on it has real value ([Risks and limits](10-risks-and-limits.md#devnet-only-test-dollars)). |
| tUSD | The embr test dollar, shown in the app as **Test dollars**. It has 6 decimals and is worth $0 ([Risks and limits](10-risks-and-limits.md#devnet-only-test-dollars)). |
| wallet | Your Solana account and the key that signs for it. Logging in with **Google or email** makes one for you ([Lock your first month](02-first-lock.md#1-log-in)). |
| SOL | Solana's own coin, used to pay network fees. On devnet it is free and has no value ([Lock your first month](02-first-lock.md#2-get-test-dollars)). |
| Solana Explorer | The public site that shows any Solana transaction or account. Every **See it** link in the app opens it, on devnet ([Lock your first month](02-first-lock.md#check-it-on-chain)). |
| faucet | **Get test dollars** in your wallet sheet. It sends 10,000 tUSD and 0.02 SOL for fees, once every 24 hours (devnet, read Dec 7 2026) ([Lock your first month](02-first-lock.md#2-get-test-dollars)). |
| Privy | The login service behind **Google or email**. It makes a Solana wallet for you, so no wallet app is needed ([Lock your first month](02-first-lock.md#1-log-in)). |
| **Labs** | The page titled **Who runs on what**: which AI labs run on which chips, with a source for each fact ([Labs and news](09-labs-and-news.md)). |
| **News** | The page titled **In the news**: links and one-line summaries of stories on what compute costs, with credit ([Labs and news](09-labs-and-news.md#what-news-shows)). |

## Agents and forecasts

| Term | Meaning |
|---|---|
| agent | An AI app you connect under **Agent** in **Yours**. It trades from its own budget, inside limits the program checks on chain. What it buys is yours ([Pair an agent](15-agents.md)). |
| pairing | The code's word for **Connect an agent**. Your wallet signs a short message, nothing is spent, and the agent's link shows once ([Pair an agent](15-agents.md#connect-and-set-limits)). |
| budget, pocket | The money you give an agent, with **Budget**, **Most per trade**, **Trades a day** and **Runs for**. What it has not spent returns when you **Disconnect** ([Pair an agent](15-agents.md#disconnect)). |
| MCP | Model Context Protocol, the way AI apps call outside tools. embr's agent link is a hosted MCP server with five tools: `get_price`, `get_markets`, `my_pocket`, `trade` and `list_positions` ([Pair an agent](15-agents.md#what-the-agent-can-do)). |
| agent link | `https://api.embr.s0nderlabs.com/mcp/<your-link>`. It appears once, under **Its link, shown once**. Whoever holds it is your agent ([Pair an agent](15-agents.md#add-the-link)). |
| approve link | `https://embr.s0nderlabs.com/approve/<id>`. An agent returns it, with `needs_approval`, for a trade above **Most per trade** or past **Trades a day**. **Hold to approve** lets the trade through ([Pair an agent](15-agents.md#approve-a-trade-above-the-limit)). |
| forecast | A yes or no question about one day's posted price, such as "Will dH100's posted price on 2026-11-09 be above $4.55?" It is not in the app ([Forecasts](../FORECAST.md)). |
| pm-AMM | An outside Solana program, `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, that runs a forecast: stakes set the odds, then the pot becomes a market. It has no price source of its own ([Forecasts](../FORECAST.md)). |
| embr-resolve | embr's second program, `res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ`. It answers a pm-AMM forecast from embr's posted price, and anyone can trigger it. One demo forecast settled on devnet on Dec 6 2026 ([Forecasts](../FORECAST.md)). |

## Words that look alike

| These | How they differ |
|---|---|
| cap, **Pay at most**, **Most per trade** | The cap is the top of a month's band. **Pay at most** is the most you pay per hour in Pro. **Most per trade** is an agent's dollar limit per trade. |
| carried, held | A carried day repeats the whole day before's price. A held cloud keeps its own last price inside a day that is still priced. |
| SEEDED band, earlier chart days | A SEEDED band comes from a GPU's first posted price. The price chart also shows days from before 2026-12-06; those come from earlier readings and are not on chain. |
| daily price, market price | The daily price comes from what clouds post. The market price is what an hour of a month sells for on Phoenix now. |
| lock, view | A lock pays you every day of its month. A view pays nothing daily: it is worth what it sells for. |
| waiting lock, rule, limit order | All three wait in **Waiting**. A waiting lock waits for its price to be on offer. A rule waits for the daily price to pass a level. A limit order rests in the Phoenix book. |
| **Collect**, **Sell back**, **Cancel**, **Withdraw** | **Collect** takes pay already earned. **Sell back** ends a lock early. **Cancel** takes back something waiting, with the money or hours it held. **Withdraw** moves filled hours or dollars to your wallet. |
| pair, pairing | A pair is one Long plus one Short. Pairing is connecting an agent. |
| H100, dH100 | H100 is the real daily price. dH100 is the **Fast demo**, with 10-minute days that replay past H100 days. |
| daily price, forecast | The daily price pays every lock. A forecast is a separate yes or no question that reads one day of it. |

## Learn more

- [The daily GPU price](07-the-daily-price.md)
- [Locks and daily pay](08-locks-and-daily-pay.md)
- [Pair an agent](15-agents.md)
