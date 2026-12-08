---
slug: why-solana
title: Why Solana
description: Solana holds the money, the locks, the order books and each day's price; reading cloud pages and keeping evidence files stay off chain.
group: For judges
order: 12
type: explanation
source: programs/embr/src/instructions/trading.rs, programs/embr/src/instructions/series.rs, programs/embr/src/instructions/index.rs, packages/client/src/actions.ts, apps/web/src/wallet/LiveWallet.tsx, apps/keeper/src/keeper.ts, ops/verify/check-deployed.sh
checked: 2026-12-08
---

# Why Solana

Solana holds embr's money and rules, so every lock, trade and daily payment is a public transaction you can check.

> [!NOTE]
> embr runs on Solana devnet with test dollars (tUSD). There is no mainnet version and no audit.

## What runs on Solana, and what does not

| On Solana (devnet) | Off chain |
|---|---|
| tUSD, every lock and the money that backs it | Reading six clouds' pricing pages every hour |
| Two Phoenix order books per chip and month | The evidence files, on `files.embr.s0nderlabs.com` |
| Each day's price, its status and the evidence file's hash | The keeper, which quotes the books and sends daily pay |
| "If" rules and each agent's limits | News, labs and the API |

Solana does not read cloud pages. A reader does that off chain and publishes one evidence file per GPU and day. The transaction that writes a day carries the cloud prices. The program checks them, takes the median and stores it with the file's hash. The file itself never goes on chain. See [The daily GPU price](07-the-daily-price.md).

## Order books a program can trade on

Each chip's month has two Phoenix Legacy order books, one for the cost side and one for the income side.

When you lock a cost or income at today's price, your wallet signs one transaction. It holds a Phoenix buy plus embr's `stream_out`, which sets up daily pay ([example on the explorer](https://explorer.solana.com/tx/SpLfwGnU3vsDKd8VPDYKRQa1tPGfdEqYisonLDnp5jJVbGDUkisCq9gaAqiM8bog2M5PdfFA1X21PQyPQaga7dE?cluster=devnet)).

Some trades happen while you are away. One is a waiting rule, such as "If H100 passes $5.00, lock my January cost for 100 hours." Another is a trade by your agent. For these, the embr program calls Phoenix itself (a CPI), signing as its own program account. Before it spends, it checks two things:

- the market is the one stored for that month and side;
- the trade fits the rule, or the agent's limits.

If the order cannot fill in full, the whole transaction fails. Any wallet may trigger a rule that is due. [This rule ran](https://explorer.solana.com/tx/hj7R58XesMDwahv93qJaL9e27cHK9Mv4Xzxg4qpUP6XE7mjuZ6BNNam86kQN8eQtk2BumuyGetSdyywzPAFm7Hw?cluster=devnet) in 62,295 compute units, 21,032 of them in Phoenix (devnet, Dec 5 2026). Here is [an agent trade inside its limits](https://explorer.solana.com/tx/3k5zKskrfJkWCwz7mT43By6eTxo34tzfwfhMKk6gmp2k6dMQyySVMv8pxvWngkRdS6sDVDPtsq8Cos81TXTVRDvL?cluster=devnet). The byte-level recipe is in [Phoenix in embr](../PHOENIX.md).

The January books are open books: their authority is the Phoenix Seat Manager ([handover on the explorer](https://explorer.solana.com/tx/65Kcq5Cvj3mjEyLeUbdGbvP6ziidSTxzd5rpN5yraegJNm3GkhQHmMZFzbbPxVM7seZw795FxcBq8sAjSzQTRs3J?cluster=devnet)). Any wallet claims its own seat, with no admin signature. That lets a **Pro** order wait in the book. A wallet claims its seat with its first waiting order on a book, for about 0.0022 SOL. About 0.0015 SOL of that is a deposit, refunded when embr closes a finished demo month's book (measured on devnet, Dec 7 2026).

## Daily pay as many small transactions

Every lock pays each day, not once at month end. You do not sign anything daily. embr's keeper sends `claim_many` transactions, each paying several locks. They need no signer, because money can only go to each lock's stored payee.

One that paid two locks (devnet, Dec 5 2026) used 17,701 compute units and a 5,000-lamport fee (0.000005 SOL), paid by the keeper ([transaction](https://explorer.solana.com/tx/jGvY2cBmgjvmp39YoieZ4cgkVwTPMMyBffZFabPYJbZHN8csj2ZCD1DH7EE3fqptKRMXHS3PU5EKm3iGkVModSb?cluster=devnet)). At that cost, paying every lock every day is practical.

## Log in with Google or email

You do not need a crypto wallet to start. **Google or email** logs you in through Privy, which makes a Solana wallet for you on first login. **Phantom** and **Solflare** connect directly, but are not yet tested on the live app. A test of the live app, logged in by email, passed 26 checks (Dec 7 2026).

## A price writer and a build you can check

The Chainlink CRE workflow writes each day into the program's `on_report` instruction. On devnet the workflow runs as `cre workflow simulate --broadcast` through Chainlink's mock forwarder, not a live Chainlink network. The program accepts a report only through the forwarder's account for embr, signed by a pinned transmitter key, from the expected workflow owner. The H100 write for Dec 6 used 18,455 compute units and a 5,000-lamport fee ([transaction](https://explorer.solana.com/tx/5f58daUyUS5qM6o9ZqTV8WX2duw2DFzniqTYvmXstj15XS8WAH3hkk7fNapA7J22Z5pYXPJvkeFquszi4byNseji?cluster=devnet)). If the workflow has not written a day by 01:30 UTC, a standby poster writes the same values through `post_fix`. More in [Chainlink CRE on Solana](../CRE.md).

The program on devnet is a reproducible `solana-verify` build of commit `2f53fcd`. [Check the deployed program](14-claims.md#check-the-deployed-program) gives the one command that proves it.

## Learn more

- [The daily GPU price](07-the-daily-price.md)
- [Claims you can check](14-claims.md)
- [Program and addresses](17-program.md)
