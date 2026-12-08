# embr UI contract (v1, H0 / H0.5, Dec 5 2026)

The agreement between the engine (programs, keeper, API) and the UI session (apps/web). The UI builds against this file, `packages/client` and the fixtures. Program names come from `docs/DESIGN.md` (authoritative for the program); this file wins for everything on the wire.

Sources merged here: HANDOFF-DRAFT sections 5.1 to 5.8, Addendum A, Addendum B (wins on conflicts) and the answers already given to the UI session. In short, Addendum B means: Phoenix is the venue and the in-program desk is only a fallback; three GPUs (H100, H200, B200) from day one; the daily price has a writer (`cre` or `standby`); there is an agent screen, a forecast card, and book and trades routes.

**Versioning.** `contractVersion` = 1 (in `/v1/config` and `CONTRACT_VERSION` in `constants.ts`); `clientVersion` = `CLIENT_VERSION` = "0.1.0". After H0 every change is additive. A breaking change bumps `CLIENT_VERSION`, gets a line in `packages/client/CHANGELOG.md`, and is announced to the UI session over native SendMessage with a pointer to the changelog.

## 1. Global rules

- **Cluster:** devnet only. Program id `embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj` (final). Phoenix Legacy program `PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY`.
- **Units.** `U = 1_000_000`. Money and prices are **micro-dollars** (`$4.59` = `4590000`). Token amounts are **base units** with 6 decimals. 1 token = 1 GPU-hour of that month. A Long + Short pair always pays exactly the cap `C` between them, so a pair costs `ceil(q * C / U)`.
- **Wire encoding.** Money, prices, token amounts and lamports are **decimal integer strings** (types `Micro`, `Units`, `Lamports` in `types.ts`). Signed only where noted (`bestCase`, `worstCase`, `net`, `change24h`, `fundingAnnualPct`). Counters stay JSON numbers: day ids, `k`, `n`, unix-second timestamps, month index, bps. Position ids and nonces (u64) are strings. Addresses and signatures are base58.
- **Days and months.** `day` = days since 1970-01-01 (civil). Month index `m = year * 12 + (month - 1)`; Jan 2027 = `24324`. Demo-clock days carry real dates.
- **Constants:** `TICK = 10000` ($0.01, prices and index values), `GRID = 50000` ($0.05, floor and cap), `LOT = 100` (program token step), `TRADE_LOT = 10000` (one Phoenix base lot, 0.01 token; every amount that goes through Phoenix is a multiple), `P_MIN = 100000`, `P_MAX = 1000000000`, `DECIMALS = 6`.
- **Band rule:** floor `F = 0.5x` the 5-day mean rounded DOWN to GRID, cap `C = 2x` rounded UP to GRID. Five days at $4.59 give F = $2.25, C = $9.20.
- **No payout math in the UI.** The UI never computes payouts, fair value or the funding sign itself. It uses the API fields and the client preview functions.
- **Formatting:** `format.usd()` and friends (bigint only, never floats).
- **Hosting:** the site is a Cloudflare **Worker** named `embr` serving static assets (not Pages). `apps/web/wrangler.jsonc` = `{name: "embr", assets: {directory: "./dist", not_found_handling: "single-page-application"}}`; deploy with `bunx wrangler deploy` run from apps/web after the build. No SSR and no Worker script: assets only, deep links fall back to `index.html`. Evidence and token files live on `files.embr.s0nderlabs.com` (ops Worker) and are unaffected by UI deploys.

## 2. Repo rules for two sessions

- The UI session owns **only `apps/web`**. It works in the git worktree at `embr/.claude/worktrees/ui` on branch `ui`. Everything else (programs, packages, apps/api, apps/keeper, ops, docs) belongs to the engine session; the UI only reads it.
- Commits go through `/seal` (or `/commit` for single-file docs) only. The UI seals its own commits with `/seal ROUTE=main` when merging, **one /seal at a time**, coordinated over native SendMessage.
- Sync from main is **fast-forward only** (`ff-only`). No merge commits, no rebases of shared history.
- Packages are consumed through the bun workspace (`@embr/client`). If the UI needs a change in `packages/client`, it asks the engine session; it does not edit it.

## 3. Client package `@embr/client`

Path `packages/client`, workspace link. Modules:

| Module | Owner lane | What it gives the UI |
|---|---|---|
| `src/types.ts` | contract | Every wire type and string union: `Side`, `TriggerKind`, `IntentState`, `SeriesStatus`, `FixStatus`, `BandGrade`, `CloudState`, `ActivityType`, `Venue`, `Writer`, `TakerSide`, `AllowanceState`, `ApprovalState`, `ForecastState`, `ErrorCode`, all route payloads, `SseEvent`, `MockAction`. |
| `src/api.ts` | contract | `createApi({ baseUrl })`: one typed method per route (section 5), `EmbrApiError { code, status, retryAt }`, `api.mock.{action,tick,reset}`. |
| `src/sse.ts` | contract | `subscribe({ baseUrl, wallet?, since? }, onEvent)` with auto reconnect and resume (section 6); `SseParser`. |
| `src/format.ts` | contract | `usd`, `perHour`, `tokens`, `gpuHours`, `sol`, `bps`, `parseUsd`, `parseTokens`, `floorTo`, `isoDate`, `dayLabel`, `monthLabel`, `shortAddress`, `countdown`. |
| `src/index.ts` | contract | Package entry: re-exports types, constants, api, sse, format and registry flat, and math as the `math` namespace (`import { usd, math } from "@embr/client"`). |
| `src/constants.ts` | contract | Protocol constants (re-exported from math.ts), `CONTRACT_VERSION`, `CLIENT_VERSION` (= `/v1/config.clientVersion`), `PROGRAM_ID`, `PHOENIX_PROGRAM_ID`, `REAL_GPUS`, `DEFAULT_GPU`, `DEMO_GPU`, explorer templates, `CRE_COPY`, `API_BASE_PROD`, `API_BASE_MOCK`. |
| `src/registry.ts` | contract | `GPUS` (labels), `isDemoGpu`, `realGpuOf`, `gpuLabel`, `tokenName`, `tokenSymbol` (demo mints carry no Metaplex metadata), `explorerTx`, `explorerAddress`, `explorerMarket`. |
| `src/math.ts` | math | DESIGN.md section 3 in bigint (band, owed, settle, fair, cone, sync, calendar). |
| `idl/embr.json`, `src/generated/`, `src/pda.ts`, `src/actions.ts`, `src/tx.ts` | skeleton / client | Codama client (Kit, generic `TransactionSigner` for Privy, Phantom, Solflare), PDA helpers, one-transaction actions, `buildAndSend`. |

**Actions** (one v0 transaction each, idempotent ATA creates first, nonces picked inside; every action takes a `@solana/kit` `TransactionSigner`; `rent_payer = owner`): `lockCost`, `lockIncome`, `buyLong`, `buyShort`, `sellLong`, `sellShort`, `exitPosition` (unstream + Phoenix sell), `streamOut`, `collect`, `setPayout`, `mintPair`, `redeemPair`, `settleTokens`, `createIntent`, `cancelIntent`, `reclaimRent`, `createAgentAllowance`, `updateAgentAllowance`, `revokeAgentAllowance`, `approveAgentTrade`, `betForecast`, `settleForecast`, `redeemForecast`, and the limit-order trio `placeLimit`, `cancelLimit`, `withdrawFills` (section 7.1). A sentence trade ("Lock my cost") = Phoenix IOC buy + `stream_out` in ONE transaction. The UI never builds Phoenix instructions itself. `buildAndSend` returns or throws typed `ErrorCode`s only; user copy lives in apps/web.

**Previews** (client functions, and the same shapes from `POST /v1/preview`):

- `TradePreview` (lockCost, lockIncome, buy, sell): `{ok, error?, venue, avgPrice, worstPrice, bestPrice, slippageBps, feeUsd, maxFillable, cost, maxLoss, bestCase, worstCase, dailyPayEstimate, paidNow, rentLamports, networkFeeLamports}`. Computed by walking the Phoenix book. `paidNow` = what a daily position pays straight back in the same transaction (the month days already settled, `series.owed(side, q)`), 0 when not daily; net cost = `cost - paidNow`. `cost` = tUSD paid (buy) or received (sell). `bestCase` / `worstCase` = signed net for the whole month. `rentLamports` is refundable rent (Position, ATAs), shown apart from `networkFeeLamports`.
- `ExitPreview`: `{ok, error?, venue, proceeds, repay, net, needsUsd?, rentLamports, networkFeeLamports}` (unstream needs `tUSD >= paid` in the wallet first; `needsUsd` says how much is missing).
- `IntentPreview`: `{ok, error?, escrowUsd, refundOnExecute, refundOnExpiry, expiryTs, rentLamports, networkFeeLamports}`.
- `ForecastPreview`: `{ok, error?, side, amountUsd, shares, avgPrice, maxPayout, priceImpactBps, rentLamports, networkFeeLamports}`.

**Mock path.** With `VITE_EMBR_MOCK=1` the actions short-circuit `buildAndSend`: they POST the action to `/v1/mock/action` (same names, section 10) and return its fake signature. The mock server updates its state and emits the matching SSE events.

## 4. Program (names exactly as `docs/DESIGN.md` sections 4 to 7)

### 4.1 Accounts

| Account | Seeds | UI reads it through |
|---|---|---|
| `Config` | `["config"]` | `/v1/config` |
| `GpuIndex` | `["gpu", gpu_id [u8;8]]` (keeps a ring of the last 96 days on-chain; older history comes from the API) | `/v1/index/*`, `/v1/explain`, `/v1/method` |
| `Series` | `["series", gpu_index, month u32 le]` | `/v1/series*`, `/v1/quotes`, `/v1/book` |
| series vault | `["vault", series]` | (not needed) |
| `Position` | `["pos", series, owner, nonce u64 le]` | `/v1/positions` |
| `Exec` | `["exec"]` (+ `["exec_usd"]`, `["exec_tok", mint]`) | (program trading authority for Phoenix CPI) |
| `Intent` | `["intent", owner, nonce u64 le]` | `/v1/intents` |
| `AgentAllowance` | `["agent", owner, agent]` | `/v1/agent/allowances` |
| `Approval` | `["approval", allowance, nonce u64 le]` | `/v1/agent/approvals/:id` |
| `FaucetUser` | `["drip", recipient]` | `/v1/faucet` |

Mints (tUSD, each series' Long and Short) are keypair mints read from `/v1/config.tokens` and the series payloads. tUSD is "embr test dollar", symbol tUSD, never USDC. The UI reads through the API; direct RPC only for its own balances and transaction confirmation. Decoded-account samples: `fixtures/accounts/*.json` (field names camelCase, integers as strings).

### 4.2 Instructions

Sent by the UI through client actions (user-signed; every init has a `rent_payer: Signer`, which is the owner):

| Instruction | Args | Signers | Used by |
|---|---|---|---|
| `stream_out` | side u8, q u64, payee, nonce u64 | owner, rent_payer | lockCost, lockIncome (after the Phoenix buy), streamOut |
| `claim` | (position) | anyone | collect |
| `claim_many` | remaining (position, payee ATA) pairs | anyone | collect all |
| `set_payout` | payee | owner | setPayout |
| `unstream` | (position) | owner | exitPosition (before the Phoenix sell) |
| `mint_pair` / `redeem_pair` | q u64 | owner | mintPair / redeemPair (advanced panel) |
| `settle` | side u8, q u64 | owner | settleTokens (after k == N) |
| `create_intent` | nonce, position_nonce, side, q, trigger_kind u8, trigger_value u32, max_price u32, daily, expiry i64 | owner, rent_payer | createIntent (escrows `ceil(max_price * q / U)`) |
| `cancel_intent` | (intent) | owner | cancelIntent |
| `reclaim_position_rent` | (position) | rent_payer | reclaimRent |
| `create_allowance` | agent, budget u64, cap_per_trade u64, trades_per_day u8, end_ts i64 | owner, rent_payer | createAgentAllowance (escrows the budget) |
| `approve_trade` | (approval) | owner, rent_payer | approveAgentTrade |
| `update_allowance` | new caps, end time and budget change (exact arg list: `idl/embr.json`) | owner | updateAgentAllowance |
| `revoke_allowance` | (allowance) | owner | revokeAgentAllowance |
| `sync` | max_days u8 | anyone | (bundled where needed) |
| Phoenix `Swap` (IOC) | num_base_lots = q / 10000, limit, full fill | owner | buy / sell / lock / exit legs |

Not sent by the UI: `initialize`, `set_roles`, `register_gpu`, `set_posters`, `set_markets`, `mint_float`, `post_fix`, `on_report` (Chainlink CRE forwarder), `carry_fix`, `list_series`, `execute_intent` (anyone; the executor pays any new Position rent and becomes its rent_payer), `expire_intent`, `agent_trade` and `request_approval` (the agent signs), `close_approval` (closes an expired Approval and refunds its rent to the rent payer), `faucet` (our server signs), `set_faucet_params` (admin). `updateAgentAllowance` maps to `update_allowance`.

### 4.3 Errors (typed codes, copy lives in apps/web)

Program (DESIGN section 7 plus the skeleton IDL): `NotAdmin, NotPoster, NotForwarder, BadWorkflow, BadReport, DayNotNext, DayNotEnded, BadValueCount, ValueOffTick, ValueOutOfRange, GraceNotOver, NotListable, AnchorsMissing, IndexStartsAfterMonth, BadBand, BadMint, BadMarket, NotLot, NotTradeLot, ZeroAmount, AmountTooLarge, MonthFinal, MonthNotFinal, NotOwner, PositionClosed, PositionOpen, InsufficientFunds, IntentExpired, IntentNotExpired, IntentNotTriggered, FixTooOld, FillIncomplete, PriceAboveMax, AllowanceRevoked, AllowanceExpired, CapExceeded, TradesPerDayExceeded, EscrowShort, ApprovalExpired, FaucetCooldown, FaucetCapReached, MathOverflow, NotFaucetOperator, BadParams, BadAccount, BadSide, ApprovalNotPending, NotImplemented`.
API: `RateLimited, TurnstileFailed, NotFound, BadRequest, Internal`. Client: `NotEnoughLiquidity, SlippageTooHigh, WalletRejected, BlockhashExpired, RpcUnavailable, SimulationFailed, PhoenixError`. Forecast resolver: `ForecastClosed, ForecastNotResolvable, ForecastNotSettled, NothingToRedeem`.

Every non-2xx API body is `{error: ErrorCode, message?, retryAt?}`.

### 4.4 Events

On-chain (DESIGN section 6): `FixPosted, FixCarried, SeriesListed, MarketsSet, FixApplied, PairMinted, PairRedeemed, PositionOpened, Claimed, PositionClosed, Unstreamed, SettledTokens, IntentCreated, IntentExecuted, IntentCancelled, IntentExpired, AllowanceCreated, AgentTrade, ApprovalRequested, ApprovalExecuted, AllowanceRevoked, FaucetDripped`. The relay turns them into the SSE events of section 6 (`AgentRefused` comes from the server only).

## 5. HTTP API

Base `https://api.embr.s0nderlabs.com` (live: Caddy on AWS in front of the relay; mock `http://localhost:8787`). CORS: embr.s0nderlabs.com, *.workers.dev (the Worker's preview host), localhost (the mock reflects any origin). Positions, intents, holdings and stats come from the relay's in-memory index (30 to 60 s fresh). Type names refer to `types.ts`; every route has a fixture (section 11).

| Route | Returns (type) |
|---|---|
| GET /v1/config | `ConfigResponse` `{clientVersion, contractVersion, cluster, programId, phoenixProgramId, usdMint, rpcHttp, rpcWs, rpcFallbackHttp, rpcFallbackWs, privyAppId, turnstileSiteKey, evidenceBase, mcpUrl, faucet:{tusd, sol, cooldownSecs}, tokens:[{mint, name, symbol, side, series, gpu, demo}], explorer:{tx, address, market}, gpus:[{id, realId, label, demo, daySecs, nextFixTs}], defaultGpu, demoId, cre:{badge, line, tooltip, standby}, nextFixTs, now, mock}` |
| POST /v1/faucet `{wallet, turnstileToken?}` | `{signature, tusd, sol, nextDripTs}` or HTTP 429/403 `{error: "FaucetCooldown" \| "FaucetCapReached" \| "RateLimited" \| "TurnstileFailed", retryAt?}` |
| GET /v1/holdings?owner= | `HoldingsResponse` `{owner, tusd, solLamports, series:[{series, gpu, month, longBalance, shortBalance, longValue, shortValue}], forecasts:[{id, side, shares}]}` |
| GET /v1/index/:gpu/today | `IndexToday` `{gpu, day, date, value, prevValue, status, n, fresh, late, writer, postedTs, signature, evidenceUrl, evidenceHash, methodHash, clouds:[{cloud, label, price, state, reads, url}], live:{provisional, readsSoFar}, nextFixTs}` |
| GET /v1/index/:gpu/history?from&to | `IndexHistory` `{gpu, points:[{day, date, value, status, seeded, writer?, signature?, clouds?}], gaps:[{from, to}]}`; real points carry per-cloud prices, seeded points (`seeded: true`, before launch) may not |
| GET /v1/explain/:gpu | `ExplainResponse` `{gpu, day, date, today, clouds:[{cloud, label, price, url, fetchedAt, state, inMedian}], median, n, note}` |
| GET /v1/method/:gpu | `MethodResponse` `{gpu, methodHash, clouds:[{cloud, label, url}], rules:{minReads, holdDays, full, degraded, postUtc, graceSecs}, text}` |
| GET /v1/evidence/:gpu/:date | 302 to `<evidenceBase>/<date>/<gpu>.json` |
| GET /v1/evidence/demo/:series/:day | 302 to `<evidenceBase>/demo/<series>/<day>.json` (`sourceDate` inside) |
| GET /v1/series?gpu= | `SeriesItem[]` `[{address, gpu, realGpu, demo, month, monthLabel, label, startDay, startTs, daySecs, n, k, floor, cap, x0, bandGrade, s, lastX, longMint, shortMint, vault, markets:{long, short}, status, fair, cone:{low, high}, quote:{bid, ask, longPrice, shortPrice, shortBid, shortAsk, validUntil, fresh}, nextFixTs}]` |
| GET /v1/series/:address | `SeriesDetail` = one `SeriesItem` + `fixes:[{k, day, date, x, c, forced, status, writer}]` |
| GET /v1/quotes/:series | `QuotesResponse` `{series, bid, ask, longPrice, shortPrice, shortBid, shortAsk, validUntil, postedTs, fair, cone}` (derived from the Phoenix books) |
| GET /v1/book/:series?side=long\|short | `BookResponse` `{series, side, market, bids:[{price, size}], asks:[...], last, spread, updatedTs}` (top 10 levels, best first) |
| GET /v1/trades/:series?side=&limit= | `TradeItem[]` `[{ts, price, size, takerSide, signature}]` (newest first, limit 1 to 200, default 50) |
| GET /v1/positions?owner= | `PositionItem[]` `[{address, series, gpu, owner, id, nonce, side, q, paid, owed, claimable, daily, closed, payee, rentPayer, openedK, nextPayTs}]` |
| GET /v1/intents?owner= | `IntentItem[]` `[{address, owner, series, gpu, nonce, positionNonce, side, q, triggerKind, triggerValue, maxPrice, daily, expiry, createdDay, escrow, state, executedSignature?}]` (open first, then history) |
| GET /v1/activity?wallet=&limit= | `ActivityItem[]` `[{id, type, ts, signature, actor, actorLabel, summary, amount?, gpu?, series?}]` (newest first; without wallet: the public feed) |
| GET /v1/stats | `{wallets, positions, paidOutTotal, fixesPosted, intentsExecuted, agentTrades, excludesOurAddresses: true, asOf}` |
| GET /v1/learn/who-runs-on-what | `{asOf, labs:[{lab, displayName, hero, heroOrder, models, chips:[{chip, gpuId, clouds, source, sourceUrl, asOf, confidence}]}]}` (`gpuId` non-null only for listed GPUs; `confidence: "confirmed" \| "reported"`) |
| GET /v1/news?gpu= | `[{id, date, title, summary, url, source, gpus, image?}]` (link + one line + credit, never copied articles); `image` = the publisher's own og:image, hotlinked, optional. Refreshed twice a day during judging (Dec 7 to 16) without a deploy |
| GET /v1/learn/labs | `{asOf, labs:[{lab, about, founded, based, ledBy, people, site, models:[{name, out}], sources:[{name, url}]}]}` (same `lab` keys and order as who-runs-on-what; `out` = "Mon YYYY", or "" when the month is not published) |
| GET /v1/learn/updated | `{news, whoRunsOnWhat, labs}`: `news` ISO UTC time the news was last checked, the other two YYYY-MM-DD (for the "Updated ..." labels) |
| GET /v1/phoenix/compute-chain | `{asOf, marketOpen, weekendNote?, markets:[{symbol, name, mark, change24h, fundingAnnualPct, per1000PerDay, payer, sentence}], twoWays:[{venue, title, line, href}], credit}` |
| GET /v1/forecasts?gpu= | `ForecastItem[]` `[{id, gpu, question, strike, compare, resolveDay, closeTs, yesPrice, noPrice, liquidityUsd, state, outcome, settleSignature}]` |
| POST /v1/agent/pair `{owner, ts, signature}` | `{agentPubkey, pairingId, mcpUrl}` (`mcpUrl` = `https://api.embr.s0nderlabs.com/mcp/<token>`, shown once). `signature` = the owner wallet's base58 signature of the pairing message (section 8). 400 bad body, 401 bad or stale signature (`ts` more than 300 s off) or a reused one, 429 `RateLimited` (per IP, per wallet, per hour; `retryAt`), 503 pairing off |
| GET /v1/agent/allowances?owner= | `AllowanceItem[]` `[{address, owner, agent, agentLabel, budget, spent, escrow, capPerTrade, tradesPerDay, tradesToday, dayStartTs, endTs, revoked, createdTs, state, pendingApprovals}]` |
| GET /v1/agent/approvals/:id | `ApprovalItem` `{id, owner, agent, series, gpu, side, q, maxPrice, daily, reason, expiresTs, state, preview}` (`preview` is a `TradePreview`) |
| POST /v1/preview | body `PreviewRequest` (`{kind: "trade" \| "exit" \| "intent" \| "forecast", ...}`), returns the matching preview (section 3). `kind: "trade"` and `kind: "intent"` take an optional `owner` (the wallet that would sign): its existing token accounts are not counted as new rent; `rentLamports` uses the cluster's real rent-exempt minimums (read from the RPC, cached for an hour), not the classic formula. `kind: "trade"` takes an optional price limit in micro-dollar strings: `maxPrice` on a buy, `minPrice` on a sell (the other one is a 400). With it the preview walks the book only up to (buy) or down to (sell) that price: `SlippageTooHigh` when the full `q` does not fit, `maxFillable` = what fits |
| GET /v1/stream?wallet=&since= | SSE (section 6) |
| GET /health, GET /status | `{ok, mock, now}`; `{ok, lastFix:{gpu:{day, writer, postedTs}}, sseClients, rpcCreditsUsed, now}` |

Notes:
- `:gpu` is one of `H100`, `H200`, `B200` or a demo id (`dH100`). Unknown ids give 404 `NotFound`.
- Series `status`: `upcoming` (listed, month not started), `active`, `final` (k == N, settle open). `fair` is the Long fair value per token at the last index value; Short fair = cap - fair. `cone` = hard bounds of a Long's value.
- `quote.longPrice` = cost of one Long now (Long best ask); `quote.shortPrice` = cost of one Short now (Short best ask). `bid`/`ask` are the Long book.
- Positions: `daily: true` means the keeper pays it every day (`claim_many`); `daily: false` means the owner collects (`claimable`). `nextPayTs` is null when closed or final.
- `n` and `fresh` on `/v1/index/:gpu/today` and `fix_posted`: `n` = values in the median, `fresh` = values read that day (`n` minus values held over from an earlier day). `status` (`full`, `degraded`, `demo`) comes from `fresh`, so a day with held values can be `degraded` even when `n` is 5.
- `/v1/explain` and `/v1/index/:gpu/today` cloud `state`: `ok`, `stale`, `failed`, `beside` (shown next to the index, not in the median, e.g. a dynamic price).
- Countdowns: use `nextFixTs` (config, gpus, series) and `nextPayTs` (positions). Never derive them from `daySecs`.

### 5.1 Config details

- `gpus` lists the real GPUs first in the order **H100, H200, B200**, then demo-clock entries: `{id: "dH100", realId: "H100", demo: true, daySecs: 600}`. `defaultGpu` = `"H100"`. `demoId` = `"dH100"` while a demo runs, else `null`. Every screen takes a GPU selector (real entries); the demo toggle uses `demoId`.
- `explorer` templates: `tx` = `https://explorer.solana.com/tx/{signature}?cluster=devnet`, `address` and `market` = `https://explorer.solana.com/address/{address}?cluster=devnet`. Helpers: `registry.explorerTx/explorerAddress/explorerMarket(x, config.explorer)`.
- `mcpUrl`: the MCP connector URL shown on the agent screen.
- `rpcHttp`/`rpcWs` = Helius browser key (domain-locked); `rpcFallbackHttp`/`rpcFallbackWs` = OrbitFlare.
- UI build-time env: only `VITE_EMBR_API_URL` and optional `VITE_EMBR_MOCK=1`. Everything else comes from `/v1/config` at runtime.
- Privy: SVM only, Google off, allowed domains embr.s0nderlabs.com, smoke.embr.s0nderlabs.com, localhost and the Worker's workers.dev preview. Turnstile: invisible mode on `POST /v1/faucet` in production, skipped in mock mode; leave a widget area in the first-run design.

### 5.2 Chainlink CRE wording (verbatim, also `config.cre` and `CRE_COPY`)

The daily price is written by embr's Chainlink CRE workflow (primary); our keeper is the standby writer. `writer` on `fix_posted`, `/v1/index/:gpu/today` and history points says which.

- Badge: **Chainlink CRE**
- Line (writer `cre`): **Posted by embr's Chainlink CRE workflow.**
- Tooltip: **A Chainlink CRE workflow reads each cloud's posted price, computes the median and writes it on-chain. For this hackathon it runs with the CRE CLI (simulate and broadcast to devnet), not a live Chainlink network. Anyone can recompute it from the evidence file.**
- Standby (writer `standby`): **Posted by embr's standby keeper (the CRE run was missed).**

Always show the evidence link next to the line.

### 5.3 Product guardrails for copy

Never imply a lab winning moves a chip's price ("who runs on what" is context, not a signal). The Phoenix compute-chain strip is context only (companies are not a GPU-hour price); state funding in words with the right sign (negative = shorts pay longs; use `payer` and `sentence`). News is link + one line + source credit.

## 6. Live events: `GET /v1/stream?wallet=&since=`

- Server-Sent Events. Event id = `slot:signature:n` (n = index of the event inside its transaction). Each `data:` line is one JSON `{type, ts, slot, signature, ...payload}`. No `event:` name is set, so `EventSource.onmessage` receives everything.
- 15 s keepalive comment (`: ping`). `retry: 3000` is sent on connect.
- Resume: the first connect passes `?since=<id>` (EventSource cannot set headers); reconnects send `Last-Event-ID`. The server keeps a ring of 500 events. If `since` is older than the ring, the server sends a `resync` event first: refetch REST state.
- With `?wallet=` the stream carries that wallet's events (owner, payee, wallet or agent equals it) plus every public event: `fix_posted, fix_carried, quote_updated, book_updated, series_listed, markets_set, fix_applied, series_settled, demo_rollover, forecast_settled, resync`. Without `wallet`: everything.
- Client: `subscribe({baseUrl, wallet, since}, (event, id) => ...)` returns `{close(), lastEventId}`. Browsers use EventSource; Bun/Node/agents use a fetch reader.

| type | payload |
|---|---|
| fix_posted | gpu, day, value, status, n, fresh, late, evidenceHash, writer |
| fix_carried | gpu, day, value |
| quote_updated | series, bid, ask, validUntil |
| book_updated | series, side, bestBid, bestAsk |
| series_listed | series, gpu, month, floor, cap, bandGrade |
| markets_set | series, longMarket, shortMarket |
| fix_applied | series, k, day, x, forced |
| series_settled | series, s, longValue, shortValue |
| bought / sold | series, side, owner, q, price, cost or proceeds, daily, venue, position? |
| order_placed | series, side, owner, way, price, q, filledNow (hours a buy took at once; 0 for a sell), usd (signed, + = into the wallet) |
| order_cancelled / fills_withdrawn | series, side, owner, base (hours back), usd (money back) |
| position_opened | series, position, owner, side, q, paidNow, daily |
| claimed | series, position, payee, amount, owedTotal |
| unstreamed | series, position, owner, q, repaid |
| pair_minted / pair_redeemed | series, owner, q, amount |
| settled_tokens | series, owner, side, q, amount |
| intent_created / intent_cancelled / intent_expired | intent, owner, series |
| intent_executed | intent, owner, series, price, q, fixDay, fixValue, spent |
| faucet_dripped | wallet, tusd, sol |
| demo_rollover | gpu, month, series |
| allowance_created | allowance, owner, agent, budget |
| allowance_revoked | allowance, owner, agent, refunded |
| agent_trade | allowance, owner, agent, series, side, q, price, cost, daily, position? |
| agent_refused | allowance, owner, agent, series, side, q, reason (ErrorCode), detail |
| agent_approval_needed | approval, allowance, owner, agent, series, side, q, maxPrice, reason, expiresTs, approveUrl |
| approval_executed | approval, allowance, owner, cost |
| forecast_bet | id, owner, side, amountUsd, shares |
| forecast_settled | id, outcome, value |
| resync | reason |

## 7. Trading on Phoenix (Advanced)

- One Phoenix Legacy spot market per series per side (Long/tUSD and Short/tUSD), addresses in `series.markets`. The keeper is the maker. Tick $0.01, 0.01-token base lots, taker fee 0.
- Trade panel: friendly step-line chart (a dot per day, drag to read, range chips) and "Price goes up" / "Price goes down". The **Advanced** toggle shows the ladder from `/v1/book/:series?side=`, recent fills from `/v1/trades/:series`, and a market link (`explorerMarket(series.markets.long)`).
- `venue` on previews and trades is `"phoenix"`. `"desk"` exists only if the Phoenix CPI path fails and the in-program desk fallback ships.

### 7.1 Limit orders on an open book (Pro)

- **Open book.** Markets created from Dec 7 2026 (512/512/1153) are handed to the **Phoenix Seat Manager** (`PSMxQbAoDWDbvd9ezQJgARyq6R9L5kJAasaLDVcZwf1`): any wallet claims its own seat and posts resting orders; the keeper stays the designated market maker and embr's admin stays the Seat Manager authority. `GET /v1/book/:series?side=` carries `openBook: boolean`: show limit orders only when it is `true` (older 128-seat markets, e.g. the demo month live at the switch, stay instant-only until they roll).
- **`placeLimit({ series, side, way: "buy" | "sell", q, price, postOnly? })`**: `way:"buy"` = a resting bid that locks `price × q` tUSD, `way:"sell"` = a resting ask that locks `q` tokens. `q` a multiple of TRADE_LOT (0.01 token), `price` a multiple of $0.01. `postOnly` (default `true`) never takes and is rejected if it would cross; `postOnly:false` takes what crosses and rests the rest. The first order on a market also claims the wallet's seat (one-time ~0.0022 SOL: seat rent ~0.00066 + a deposit ~0.0015 that embr refunds to the wallet when the month's market closes).
- **`cancelLimit({ series, side, orders? })`**: cancels the listed order ids (or, with `orders` left out, every order of the wallet on that market) and withdraws everything to the wallet in the same transaction. An empty list is refused (`BadParams`), never read as "all". Cancel and withdraw keep working after a market closes.
- **Instant trades and your own orders.** A wallet's instant buy or sell that would meet its own resting order cancels that order instead of failing (Phoenix CancelProvide); the cancelled order's funds show up in `unsettled` until `withdrawFills`.
- **`withdrawFills({ series, side })`**: fills land as free funds inside the market; this moves them to the wallet (resting orders stay). A filled buy gives tokens, which `streamOut` can turn into daily pay (a "limit lock" is these two steps; locks themselves stay instant).
- **`GET /v1/orders?owner=`** -> `{orders:[{id, series, gpu, month, side, way, price, q}], unsettled:[{series, side, usd, q}], seats:[{series, side}]}`. `seats` = markets where the wallet already holds a Phoenix seat (its next order there claims none and pays no seat deposit). `id` is `"b-<ticks>-<seq>"` / `"a-<ticks>-<seq>"`, the value `cancelLimit` takes; `q` is the remaining size; `unsettled` = fill proceeds waiting for `withdrawFills`.
- Errors: `BookClosed` (market not open), `BadParams` (price off tick, post-only would cross), `NotTradeLot`, `InsufficientFunds`, plus Phoenix failures as `PhoenixError`. The mock accepts the same three actions (non-crossing orders rest and never fill; `postOnly:false` at a crossing price trades at once; cancel refunds).

## 8. Agent screen

1. The user taps "Connect an agent". The wallet signs (`signMessage`, the plain UTF-8 bytes, no prefix; Phantom, Solflare and Privy all do this) exactly

   ```
   embr agent pairing
   owner: <owner address>
   ts: <unix seconds, now>
   ```

   (lines joined by `\n`, no trailing newline; `agentPairMessage(owner, ts)` in `apps/agent/src/proof.ts` builds it), then `POST /v1/agent/pair {owner, ts, signature}` (`signature` in base58) returns `{agentPubkey, pairingId, mcpUrl}`. A signature is good for 300 s around the server clock and is accepted once (sign a fresh `ts` for each pairing). Each pairing gets a fresh agent key; a wallet keeps at most 10 pairings (the oldest unfunded one past 15 minutes is dropped). `mcpUrl` carries the secret connector token: show it once, never log it.
2. The user sets the pocket: budget, cap per trade, trades per day, end date, then signs `createAgentAllowance(agent = agentPubkey, ...)`. **The budget is escrowed** in the program at once (`AgentAllowance.escrow`).
3. The agent trades through the MCP connector (`config.mcpUrl`). Within the caps it trades on its own (`agent_trade`); tokens or positions always go to the OWNER.
4. Above the cap the agent creates an approval: SSE `agent_approval_needed` with `approveUrl` = `https://embr.s0nderlabs.com/approve/<id>`. The web app route **`/approve/:id`** loads `GET /v1/agent/approvals/:id` (with its `preview`) and the owner signs `approveAgentTrade` (outside the cap, within escrow). Approvals expire (`expiresTs`).
5. Refusals (revoked, expired, trades per day used, escrow short) arrive as `agent_refused` with a typed `reason`.
6. "Disconnect" = `revokeAgentAllowance`: escrow refunded, effective at once.

## 9. Forecast card (last in, first cut)

"Will H100 be above $5 on Jan 31?" with odds, bet Yes/No (pm-AMM pool), and anyone can press Settle once embr's price for `resolveDay` is posted. `GET /v1/forecasts?gpu=`; actions `betForecast`, `settleForecast`, `redeemForecast`; preview `forecastPreview`. Prices are per share in micro-dollars (a winning share pays $1). Keep the slot removable.

## 10. Mock mode

```
bun install                       # once, at the repo root
bun run --cwd apps/api dev:mock   # http://localhost:8787
```

Env: `PORT` (8787), `MOCK_TICK_MS` (30000: a scripted demo day every 30 s; `0` = manual, countdowns then assume a 600 s demo day), `MOCK_FROZEN=1` (clock fixed at the fixture instant and no scripted days, so GET responses equal the fixture files until you POST an action or a tick), `MOCK_EMPTY_WALLETS=1` (new wallets start empty; default: any wallet is seeded like the fixture wallet, so a real Phantom address shows a populated app at once).

- Every route of section 5 is served from the in-memory world the fixtures are generated from. Faucet and actions return fake signatures.
- The scripted demo day (every tick): `fix_posted` (dH100, writer mostly `cre`, every fifth day `standby`), `fix_applied`, `quote_updated` + `book_updated` (the maker requotes), `claimed` for daily positions (the keeper pays), triggered intents execute (`intent_executed`), and at k == N: `series_settled`, then on the next tick `series_listed` + `markets_set` + `demo_rollover` for the next demo month. The mock runs a demo day every 30 s; on devnet a demo day is 600 s. Use `nextFixTs`.
- `POST /v1/mock/action {type, ...}` (`MockAction` in types.ts) mutates positions, intents, holdings, allowances, approvals and forecasts and emits the matching events. Types: `lockCost, lockIncome, buyLong, buyShort, sellLong, sellShort, streamOut, exitPosition, collect, setPayout, mintPair, redeemPair, settleTokens, createIntent, cancelIntent, executeIntent, createAgentAllowance, updateAgentAllowance, revokeAgentAllowance, agentTrade, approveAgentTrade, betForecast, settleForecast, redeemForecast`. Returns `{ok: true, signature, created?, events}` or HTTP 4xx `{ok: false, error, message?}`. `agentTrade` simulates the agent: within caps -> `agent_trade`; above the cap -> `agent_approval_needed` (`created` = approval id); otherwise -> `agent_refused` + the error.
- `POST /v1/mock/tick` advances one demo day now; `POST /v1/mock/reset` rebuilds the world.
- Fixture wallet: `GxKxH7dd252ksDCC6Aw7DUFjmqPdu67jTykKMz36dWWC` (2,450 tUSD, 4 positions incl. one closed, 4 intents incl. history, an agent pocket with a pending approval, forecast shares). Addresses in fixtures are valid-looking base58 but are NOT real devnet accounts or PDAs.

## 11. Fixtures (`packages/client/fixtures/`)

Rendered at Mon Dec 7 2026 09:00 UTC by `bun run --cwd apps/api gen:fixtures`. `manifest.json` maps every route (with its exact query) to its file. State: H100 $4.59, H200 $5.40, B200 $7.70 (B200 `degraded`, 4 clouds); one real posted day (Dec 6) plus 30 seeded days (H200 has a 2-day gap); January 2027 series for all three GPUs (`upcoming`, band `seeded`: H100 F $2.25 / C $9.20, H200 $2.70 / $10.80, B200 $3.85 / $15.40); the dH100 December 2026 demo month mid-way at k = 12 of 31.

| Files | Route |
|---|---|
| `config.json`, `health.json`, `status.json`, `stats.json` | config, health, status, stats |
| `faucet.ok.json`, `faucet.cooldown.json` | POST /v1/faucet (200, 429) |
| `holdings.json`, `positions.json`, `intents.json`, `activity.json`, `activity.wallet.json` | wallet views (fixture wallet) |
| `index/<gpu>.today.json`, `index/<gpu>.history.json`, `explain/<gpu>.json`, `method/<gpu>.json` | index routes for H100, H200, B200, dH100 |
| `series.json`, `series.H100.json`, `series/<gpu>-<yyyy-mm>.json` | series list, filtered list, detail |
| `quotes/<key>.json`, `book/<key>.<side>.json`, `trades/<key>.<side>.json` | quotes, Phoenix book, fills |
| `learn/who-runs-on-what.json`, `news.json`, `phoenix/compute-chain.json`, `forecasts.json` | Learn, news, Phoenix strip, forecasts |
| `agent/pair.json`, `agent/allowances.json`, `agent/approval.json` | agent routes |
| `preview/*.json` | POST /v1/preview (lockCost, lockIncome, sell, too big, exit, intent, forecast) |
| `mock/action.*.json` | POST /v1/mock/action (lockCost, agentTrade ok / approval / refused) |
| `sse/demo-day.json` | one lockCost then one scripted demo day, as SSE frames `{id, data}` |
| `accounts/*.json` | decoded on-chain accounts (Config, GpuIndex, Series, Position, Intent, AgentAllowance, Approval, FaucetUser) |

Cloud prices, news items and Learn entries in the fixtures are **illustrative placeholders** (news links point at example.com). Real data replaces them at H2/H3.

## 12. Delivery

No clock table. Drops are announced over native SendMessage as gates pass: **H0** (this file, IDL v0, fixtures), **H0.5** (client, mock API and SSE), then live drops at G3, G4 and G5 (live config and faucet, the dH100 demo month, every route live, fixtures from real devnet state, final program with the same id and IDL).
