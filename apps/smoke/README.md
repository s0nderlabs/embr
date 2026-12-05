# apps/smoke: sign check page (devnet)

A small static page at **https://smoke.embr.s0nderlabs.com** that proves each login can sign a
real embr transaction on devnet, end to end:

1. **Connect**: Phantom, Solflare (wallet-standard: the extension on desktop, or on a phone a
   universal link that reopens this page inside the wallet's own browser) or **Email** (Privy,
   Solana embedded wallet created on first login).
2. **Get test dollars**: `POST https://api.embr.s0nderlabs.com/v1/faucet` (10,000 tUSD + 0.02 SOL,
   once a day per wallet, 5 per IP per hour).
3. **Lock 1 GPU-hour on the demo month**: preview first (`loadTradeContext` + `lockCostPreview`),
   then `lockCost` from `@embr/client` with `maxPrice` = the preview's `worstPrice` (no fill above
   the previewed level; a requote fails the buy instead): Phoenix IOC buy of 1 Long + `stream_out` (daily) in ONE
   transaction on the live dH100 demo month (picked from `GET /v1/series?gpu=dH100`).
4. **Collect**: `collect` (claim / claim_many) over the wallet's open positions.

Every result shows its explorer link, and a log at the bottom keeps the steps and typed errors.

## How signing works

All wallets go through one adapter, `bytesSigner` in `src/signers.ts`: a kit
`TransactionModifyingSigner` that encodes the compiled transaction, lets the wallet sign the wire
bytes (wallet-standard `solana:signTransaction` on `solana:devnet`, Privy `useSignTransaction`, or
the dev keypair), and decodes the result. `buildAndSend` from `@embr/client` then simulates, sends
the signed bytes through the devnet RPC from `/v1/config` and confirms. The wallet never sends, so
its own network setting does not decide where the transaction lands (Phantom still shows mainnet
balances unless Testnet mode is on).

## Dev

```bash
bun run --cwd apps/smoke dev        # http://localhost:5173, shows a "Test keypair" button
bun run --cwd apps/smoke build      # tsc + vite build; the test keypair is compiled out
bun run --cwd apps/smoke deploy     # build + wrangler deploy (Worker embr-smoke, static assets)
```

The "Test keypair" button only exists in `vite dev` (or a build with `VITE_SMOKE_DEV=1`). It keeps
a throwaway devnet key in localStorage and signs through the same `bytesSigner` adapter.

`vite.config.ts` rewrites `process.env['NODE_ENV']` inside `packages/client/src/generated` (the
Codama client reads it, the browser has no `process`).

## Deploy

Worker `embr-smoke` (assets only, `wrangler.jsonc`), account 81063c5a2fe850ff469344c1c4bb294b, custom
domain `smoke.embr.s0nderlabs.com` attached by wrangler (`routes[].custom_domain`). Privy allowed
origins: smoke.embr.s0nderlabs.com, embr.s0nderlabs.com, localhost:5173, localhost:5199.
