---
slug: built-dec-1-9
title: Built Dec 1 to 9
description: Every line of embr's code was written during the hackathon, and the git history shows it.
group: For judges
order: 13
type: explanation
source: git log, programs/embr/src/lib.rs, programs/embr-resolve/src, packages/sources/seed/H100.json, ops/standby/README.md, apps/keeper/src/demo.ts
checked: 2026-12-08
---

# Built Dec 1 to 9

embr grows out of an idea from our earlier project, agate; every line of code here was written during the hackathon.

embr is built for the Solana Foundation Perps and Prediction Markets hackathon.

## Repo activity

The first commit is `773c254`, on Dec 5 2026. There are no commits before it. By Dec 7 2026, 20:53 WIB, the history held 58 commits. That is 14 on Dec 5, 16 on Dec 6 and 28 on Dec 7 (WIB, UTC+7).

```bash
git log --reverse --format='%h %ad %s' --date=short | head -2
```

```text
773c254 2026-12-05 feat: scaffold anchor 1.2.2 workspace with hello program and design
6253850 2026-12-05 feat: add embr-math crate with python model, golden vectors and ts mirror
```

The count grows as work lands through Dec 9.

## Built in the window

- The embr program: monthly series, daily pay, intents, agent allowances, the faucet and the daily price. `programs/embr`
- The forecast resolver, which answers yes/no bet vaults on pm-AMM from embr's posted price. `programs/embr-resolve`
- The lock math, checked against a Python model. `crates/embr-math`, `tools/model`
- The cloud price readers, the daily median and the evidence files. `packages/sources`
- The typed client and transaction builder. `packages/client`
- Phoenix encoders and a book decoder. `packages/phoenix`
- Labs and news data. `packages/learn`, `data/learn`
- The web app: the sentence, **Simple** and **Pro**, **Who runs on what** (**Labs** on a phone), **News**, **Yours** and the phone layout. `apps/web`
- The live API, its event stream and the faucet. `apps/api`
- The Chainlink CRE workflow that posts the daily price. `apps/cre`
- The hourly cloud reader and the standby poster. `apps/reader`
- The keeper: market maker, crank, intent executor and demo clock. `apps/keeper`
- The MCP server that paired AI agents trade through. `apps/agent`
- The pm-AMM forecast client. `apps/forecast`
- A sign-in test page for Phantom, Solflare and Privy email. `apps/smoke`
- Devnet setup, end-to-end runs, verified-build scripts, runbooks. `ops/`
- Tests on each push to main and pull request, and the web deploy. `.github/workflows`
- The reference docs and these pages. `docs/`

## How to check it

Every file entered this repo in a commit dated Dec 5 2026 or later: read the git history. The **Fast demo** replays 50 days (Oct 1 to Nov 19 2026) of cloud price pages saved by an earlier price logger of ours, recomputed with embr's own code (`packages/sources/seed`).

## Learn more

- [Claims you can check](14-claims.md)
- [Why Solana](12-why-solana.md)
- [Architecture](18-architecture.md)
