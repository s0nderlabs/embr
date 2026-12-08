<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/embr-horizontal-breathe-dark.svg">
    <img src="docs/assets/embr-horizontal-breathe.svg" alt="embr" width="260">
  </picture>
</p>

<p align="center"><b>Trade what AI runs on.</b><br>
Lock next month's GPU cost or income by tapping one sentence. Paid every day, fully backed, no liquidations.</p>

<p align="center">
  <a href="https://www.youtube.com/watch?v=efL01sNokkg"><img src="docs/assets/embr-pitch-film.jpg" alt="Watch the embr pitch film (46 seconds)" width="640"></a><br>
  <sub>Watch the pitch film (46 s) · <a href="https://www.youtube.com/watch?v=8DKE9u1FLds">Technical walkthrough (4 min)</a></sub>
</p>

<p align="center">
  <a href="https://embr.s0nderlabs.com">Open embr</a> ·
  <a href="https://www.youtube.com/watch?v=efL01sNokkg">Pitch film</a> ·
  <a href="https://www.youtube.com/watch?v=8DKE9u1FLds">Technical walkthrough</a> ·
  <a href="https://embr.s0nderlabs.com/docs">Docs</a> ·
  <a href="docs/site/11-judges.md">For judges</a> ·
  <a href="https://explorer.solana.com/address/embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj?cluster=devnet">Verify on chain</a>
</p>

<p align="center"><sub>Solana devnet, test dollars. A hackathon build, not audited.</sub></p>

Renting an H100 costs a few dollars an hour, and that price moves. A team that rents GPUs cannot fix next month's
bill, and a team that owns them cannot fix next month's income. embr turns that price into one sentence you can tap:

> Lock my January H100 cost at $4.64 for 100 hours.
> Lock my January H100 income at $4.59 for 100 hours.
> If H100 passes $5.00, lock my January cost for 100 hours.
> I think January H100 gets pricier. Back 100 hours at $4.64.

<details>
<summary><b>For hackathon judges</b> · a three-minute try, a 30-second check, and where to look</summary>

<br>

**Try it (three minutes).** Open https://embr.s0nderlabs.com, log in with email or Google (or Phantom or Solflare),
take test dollars from your wallet sheet, turn on the fast demo (a day every 10 minutes), tap the cost sentence, review,
hold to sign, and watch the first day pay into **Yours**. Step by step: [For judges](docs/site/11-judges.md).

**Check a daily price (30 seconds).** Read the newest H100 price, then hash its public evidence file. The hash
must equal `evidenceHash`:

```bash
curl -s https://api.embr.s0nderlabs.com/v1/index/H100/today | jq -c '{date, value, writer, evidenceHash}'
curl -s "$(curl -s https://api.embr.s0nderlabs.com/v1/index/H100/today | jq -r .evidenceUrl)" | shasum -a 256
```

**Where to look.** The program: `programs/embr`. The price: `packages/sources`, `apps/reader`, `apps/cre`. Phoenix
trades from the program: `programs/embr` with `packages/phoenix`. The app: `apps/web`. The agent: `apps/agent`.
Every claim with its file and line: [Claims you can check](docs/site/14-claims.md). Every transaction:
[TX-LINKS](docs/TX-LINKS.md#start-here). What is not built yet: [Risks and limits](docs/site/10-risks-and-limits.md).

</details>

## How it works

1. **One price a day.** Each day embr takes the on-demand list prices that clouds post for an H100, H200 or B200 and
   keeps the middle one. The number and the hash of its public evidence file go on chain.
2. **A month you can lock.** Each month has a cap set before it opens. A lock puts the cap in up front and splits it
   two ways: the cost side gets the month's average price, the income side gets the cap minus it. Together they
   always pay exactly the cap, so nobody can be liquidated or owe more than they put in.
3. **Paid every day.** As each day's price lands, that day's share is ready to collect. Close early any time at the
   order book's price.

The full picture, with a worked example in dollars: [Locks and daily pay](docs/site/08-locks-and-daily-pay.md).

## Why Solana

The month's order books are Phoenix markets, and the embr program trades on them itself, so a rule ("if H100 passes
$5.00") or an AI agent's trade fills on chain at a price limit, in one transaction. Daily pay is many small
transactions, which Solana makes cheap enough to send every day. More: [Why Solana](docs/site/12-why-solana.md).

## Built Dec 1 to 9

embr grows out of an idea from our earlier project, agate; every line of code here was written during the
hackathon, and every commit is from Dec 5 2026 on. Built here: the Solana program, the sentence app, rules and agent trades that fill
on Phoenix from the program, and the pm-AMM forecast resolver. The full split: [Built Dec 1 to 9](docs/site/13-built-dec-1-9.md).

## Live on Solana devnet

| | Address |
|---|---|
| embr program | [`embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj`](https://explorer.solana.com/address/embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj?cluster=devnet) |
| embr-resolve (pm-AMM forecasts) | [`res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ`](https://explorer.solana.com/address/res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ?cluster=devnet) |
| Test dollar (tUSD) | [`7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC`](https://explorer.solana.com/address/7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC?cluster=devnet) |

Every series, market and key: [Program and addresses](docs/site/17-program.md).

## Docs

- [Lock your first month](docs/site/02-first-lock.md): from log in to your first daily payout.
- [The daily GPU price](docs/site/07-the-daily-price.md): where the number comes from and how to check a day.
- [Locks and daily pay](docs/site/08-locks-and-daily-pay.md): what a lock pays, with numbers.
- [Risks and limits](docs/site/10-risks-and-limits.md): what embr is not, yet.
- [Pair an agent](docs/site/15-agents.md) and the [API](docs/site/16-api.md): for builders.
- All pages: [docs/site](docs/site/), or rendered at https://embr.s0nderlabs.com/docs.

<details>
<summary><b>Run it locally</b></summary>

<br>

```bash
bun install
cd packages/client && bun test     # likewise in the other packages and apps
cargo test -p embr-math            # the math, with golden vectors
anchor build && cargo test -p embr # the program in LiteSVM
```

Every suite and its latest count: [For judges](docs/site/11-judges.md#results).

</details>

## Credits

Prices: each cloud's own public price page, read as posted. Order books: Phoenix. The daily fix is written by a
Chainlink CRE workflow (run with `simulate --broadcast` and a mock forwarder on devnet) or a standby poster. Logins:
Privy, Phantom, Solflare. Devnet RPC: Helius. Built with AI coding tools (Claude Code); the team directed, reviewed and tested every
change. Interface sounds: [Mixkit](https://mixkit.co) (see [apps/web/public/sounds](apps/web/public/sounds/README.md)).

Licensed under [Apache-2.0](LICENSE), see also [NOTICE](NOTICE), except the sound files in `apps/web/public/sounds/`: they are Mixkit
sound effects under the [Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree), which allows
them inside embr but not on their own, so the Apache licence does not cover them.
