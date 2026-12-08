// @embr/client wire types: the UI contract in code. docs/CONTRACT.md is the prose version.
//
// Wire rules (see CONTRACT.md section 1):
// - Money, prices and token amounts are decimal STRINGS of integers (never floats):
//   `Micro` = micro-dollars (U = 1_000_000 per dollar), `Units` = token base units
//   (6 decimals, 1 token = 1 GPU-hour), `Lamports` = SOL lamports.
// - Counters stay JSON numbers: day ids, k, n, unix-second timestamps, month index, bps.
// - Addresses and signatures are base58 strings.

// ---------------------------------------------------------------------------
// Scalars and string unions

/** Micro-dollars as a decimal string, e.g. "4590000" = $4.59. May be negative only where noted (PnL). */
export type Micro = string;
/** Token base units as a decimal string (6 decimals): "1000000" = 1 GPU-hour token. */
export type Units = string;
/** Lamports as a decimal string. */
export type Lamports = string;
/** base58 public key. */
export type Address = string;
/** base58 transaction signature. */
export type Signature = string;
/** Unix seconds. */
export type Ts = number;
/** Days since 1970-01-01 (civil, proleptic Gregorian). On demo indexes the day still carries a real date. */
export type DayId = number;
/** Month index m = year * 12 + (month - 1). Jan 2027 = 24324. */
export type MonthIndex = number;

/** Real GPU ids in display order. Demo-clock ids are prefixed with "d" (e.g. "dH100"). */
export type RealGpuId = "H100" | "H200" | "B200";
export type GpuId = RealGpuId | `d${RealGpuId}`;

/** "long" | "short". Same binding as math.ts (one definition, so `export *` of both stays unambiguous). */
import type { Side } from "./math";
export type { Side };
export type TriggerKind = "above" | "below";
export type IntentState = "open" | "executed" | "cancelled" | "expired";
/** upcoming: listed, month not started. active: 0 <= k < N and started. final: k == N, settle open. */
export type SeriesStatus = "upcoming" | "active" | "final";
export type FixStatus = "full" | "degraded" | "demo" | "carried";
export type BandGrade = "rule" | "stale" | "seeded";
/** ok: read today. stale: last good read is older than today. failed: no read. beside: shown next to the index, not in the median. */
export type CloudState = "ok" | "stale" | "failed" | "beside";
/** Where a trade fills. Phoenix is the venue; desk is the in-program fallback (only if Phoenix CPI fails). */
export type Venue = "phoenix" | "desk";
/** Who wrote a daily fix: the Chainlink CRE workflow (primary) or embr's standby keeper. */
export type Writer = "cre" | "standby";
export type TakerSide = "buy" | "sell";
export type AllowanceState = "active" | "expired" | "revoked" | "exhausted";
export type ApprovalState = "pending" | "executed" | "expired" | "rejected";
export type ForecastState = "open" | "closed" | "settled";
export type ForecastOutcome = "yes" | "no";
export type ForecastSide = "yes" | "no";
export type FundingPayer = "longs" | "shorts" | "none";
export type Cluster = "devnet";

export type ActivityType =
  | "fix_posted"
  | "fix_carried"
  | "series_listed"
  | "series_settled"
  | "bought"
  | "sold"
  | "position_opened"
  | "claimed"
  | "unstreamed"
  | "pair_minted"
  | "pair_redeemed"
  | "settled_tokens"
  | "order_placed"
  | "order_cancelled"
  | "fills_withdrawn"
  | "intent_created"
  | "intent_executed"
  | "intent_cancelled"
  | "intent_expired"
  | "faucet_dripped"
  | "allowance_created"
  | "allowance_revoked"
  | "agent_trade"
  | "agent_refused"
  | "agent_approval_needed"
  | "approval_executed"
  | "forecast_bet"
  | "forecast_settled";

/** Typed error codes. User-facing copy lives in apps/web, keyed by these. */
export type ProgramErrorCode =
  | "NotAdmin" | "NotPoster" | "NotForwarder" | "BadWorkflow" | "BadReport" | "DayNotNext" | "DayNotEnded"
  | "BadValueCount" | "ValueOffTick" | "ValueOutOfRange" | "GraceNotOver" | "NotListable" | "AnchorsMissing"
  | "IndexStartsAfterMonth" | "BadBand" | "BadMint" | "BadMarket" | "NotLot" | "NotTradeLot" | "ZeroAmount"
  | "AmountTooLarge" | "MonthFinal" | "MonthNotFinal" | "NotOwner" | "PositionClosed" | "PositionOpen"
  | "InsufficientFunds" | "IntentExpired" | "IntentNotExpired" | "IntentNotTriggered" | "FixTooOld"
  | "FillIncomplete" | "PriceAboveMax" | "AllowanceRevoked" | "AllowanceExpired" | "CapExceeded"
  | "TradesPerDayExceeded" | "EscrowShort" | "ApprovalExpired" | "FaucetCooldown" | "FaucetCapReached"
  | "MathOverflow"
  // in the skeleton IDL beyond DESIGN.md section 7
  | "NotFaucetOperator" | "BadParams" | "BadAccount" | "BadSide" | "ApprovalNotPending" | "NotImplemented"
  // appended after the skeleton (IDL codes 6048..6052)
  | "BadHeldMask" | "WrongTransmitter" | "NotUpgradeAuthority" | "ApprovalNotExpired" | "BadDate";
export type ApiErrorCode = "RateLimited" | "TurnstileFailed" | "NotFound" | "BadRequest" | "Internal";
/** Raised client-side (before or after sending), never by the program. */
export type ClientErrorCode =
  | "NotEnoughLiquidity" | "SlippageTooHigh" | "WalletRejected" | "BlockhashExpired" | "RpcUnavailable"
  | "SimulationFailed" | "PhoenixError" | "BookClosed";
/** Forecast resolver (embr-resolve program, last in, first cut). */
export type ResolveErrorCode = "ForecastClosed" | "ForecastNotResolvable" | "ForecastNotSettled" | "NothingToRedeem";
export type ErrorCode = ProgramErrorCode | ApiErrorCode | ClientErrorCode | ResolveErrorCode;

/** Every non-2xx API body. */
export interface ApiErrorBody {
  error: ErrorCode;
  message?: string;
  retryAt?: Ts;
}

// ---------------------------------------------------------------------------
// GET /v1/config

export interface GpuEntry {
  id: GpuId;
  /** Real GPU this entry tracks (same as id for real entries; "H100" for "dH100"). */
  realId: RealGpuId;
  label: string;
  demo: boolean;
  /** 86400 for real indexes, 600 for demo-clock indexes. Use nextFixTs for countdowns, never compute it. */
  daySecs: number;
  nextFixTs: Ts;
}

export interface TokenEntry {
  mint: Address;
  name: string;
  symbol: string;
  side: Side | "usd";
  series: Address | null;
  gpu: GpuId | null;
  demo: boolean;
}

export interface CreCopy {
  badge: string;
  line: string;
  tooltip: string;
  standby: string;
}

export interface ConfigResponse {
  clientVersion: string;
  contractVersion: number;
  cluster: Cluster;
  programId: Address;
  phoenixProgramId: Address;
  usdMint: Address;
  rpcHttp: string;
  rpcWs: string;
  rpcFallbackHttp: string;
  rpcFallbackWs: string;
  privyAppId: string;
  turnstileSiteKey: string | null;
  evidenceBase: string;
  mcpUrl: string;
  faucet: { tusd: Micro; sol: Lamports; cooldownSecs: number };
  tokens: TokenEntry[];
  /** Templates: replace {signature} / {address}. */
  explorer: { tx: string; address: string; market: string };
  /** Real GPUs first in the order H100, H200, B200, then demo-clock entries (demo: true). */
  gpus: GpuEntry[];
  defaultGpu: RealGpuId;
  /** The demo-clock GPU the demo toggle uses, or null when no demo is running. */
  demoId: GpuId | null;
  cre: CreCopy;
  nextFixTs: Ts;
  now: Ts;
  mock: boolean;
}

// ---------------------------------------------------------------------------
// POST /v1/faucet

export interface FaucetRequest {
  wallet: Address;
  turnstileToken?: string;
}
export interface FaucetOk {
  signature: Signature;
  tusd: Micro;
  sol: Lamports;
  nextDripTs: Ts;
}
export interface FaucetErr {
  error: "FaucetCooldown" | "FaucetCapReached" | "RateLimited" | "TurnstileFailed";
  retryAt?: Ts;
}
export type FaucetResponse = FaucetOk | FaucetErr;

// ---------------------------------------------------------------------------
// GET /v1/holdings?owner=

export interface HoldingSeries {
  series: Address;
  gpu: GpuId;
  month: MonthIndex;
  longBalance: Units;
  shortBalance: Units;
  /** Mark value of the balance at the current book (best bid), micro-dollars. */
  longValue: Micro;
  shortValue: Micro;
}
export interface HoldingsResponse {
  owner: Address;
  tusd: Micro;
  solLamports: Lamports;
  series: HoldingSeries[];
  /** Forecast shares held (empty when the forecast card is cut). */
  forecasts: { id: string; side: ForecastSide; shares: Units }[];
}

// ---------------------------------------------------------------------------
// Index: GET /v1/index/:gpu/today, /history, /v1/explain/:gpu, /v1/method/:gpu

export interface CloudRead {
  cloud: string;
  label: string;
  price: Micro | null;
  state: CloudState;
  /** Number of successful reads that went into today's value for this cloud. */
  reads: number;
  url: string;
}

export interface IndexToday {
  gpu: GpuId;
  day: DayId;
  date: string; // YYYY-MM-DD
  value: Micro;
  prevValue: Micro | null;
  status: FixStatus;
  /** Values in the median (clouds read that day plus values held over from earlier days). */
  n: number;
  /** Values read fresh that day (n minus held-over values). `status` comes from this count. */
  fresh: number;
  late: boolean;
  writer: Writer;
  postedTs: Ts;
  signature: Signature;
  evidenceUrl: string;
  evidenceHash: string; // hex sha256
  methodHash: string; // hex sha256
  clouds: CloudRead[];
  /** Today's in-progress reads (the day not yet posted). */
  live: { provisional: Micro | null; readsSoFar: number };
  nextFixTs: Ts;
}

export interface HistoryPoint {
  day: DayId;
  date: string;
  value: Micro;
  status: FixStatus;
  /** true for pre-launch points seeded from the reference logger (not on-chain). */
  seeded: boolean;
  writer?: Writer;
  signature?: Signature;
  /** Per-cloud prices for real (non-seeded) points; seeded points may omit it. */
  clouds?: Record<string, Micro | null>;
}
export interface IndexHistory {
  gpu: GpuId;
  points: HistoryPoint[];
  gaps: { from: DayId; to: DayId }[];
}

export interface ExplainCloud {
  cloud: string;
  label: string;
  price: Micro | null;
  url: string;
  fetchedAt: Ts | null;
  state: CloudState;
  inMedian: boolean;
}
export interface ExplainResponse {
  gpu: GpuId;
  day: DayId;
  date: string;
  today: Micro;
  clouds: ExplainCloud[];
  median: Micro;
  n: number;
  note: string;
}

export interface MethodResponse {
  gpu: GpuId;
  methodHash: string;
  clouds: { cloud: string; label: string; url: string }[];
  rules: { minReads: number; holdDays: number; full: number; degraded: number; postUtc: string; graceSecs: number };
  text: string;
}

// ---------------------------------------------------------------------------
// Series, quotes, Phoenix book and trades

export interface SeriesQuote {
  /** Long book best bid / best ask. */
  bid: Micro;
  ask: Micro;
  /** Cost of one Long token now (Long best ask). */
  longPrice: Micro;
  /** Cost of one Short token now (Short best ask). */
  shortPrice: Micro;
  shortBid: Micro;
  shortAsk: Micro;
  validUntil: Ts;
  fresh: boolean;
}

export interface SeriesItem {
  address: Address;
  gpu: GpuId;
  realGpu: RealGpuId;
  demo: boolean;
  month: MonthIndex;
  monthLabel: string; // "January 2027"
  label: string; // "H100 January 2027"
  startDay: DayId;
  startTs: Ts;
  daySecs: number;
  n: number;
  k: number;
  floor: Micro;
  cap: Micro;
  x0: Micro;
  bandGrade: BandGrade;
  /** Sum of clamped daily values so far (micro-dollars). */
  s: Micro;
  lastX: Micro | null;
  longMint: Address;
  shortMint: Address;
  vault: Address;
  /** Phoenix market addresses (null until set_markets). */
  markets: { long: Address | null; short: Address | null };
  status: SeriesStatus;
  /** Long fair value per token at the last index value. */
  fair: Micro;
  cone: { low: Micro; high: Micro };
  quote: SeriesQuote;
  nextFixTs: Ts;
}

export interface SeriesFix {
  k: number; // 1-based count after applying this day
  day: DayId;
  date: string;
  x: Micro;
  c: Micro; // clamped value
  forced: boolean;
  status: FixStatus;
  writer: Writer | null;
}
export interface SeriesDetail extends SeriesItem {
  fixes: SeriesFix[];
}

export interface QuotesResponse {
  series: Address;
  bid: Micro;
  ask: Micro;
  longPrice: Micro;
  shortPrice: Micro;
  shortBid: Micro;
  shortAsk: Micro;
  validUntil: Ts;
  postedTs: Ts;
  fair: Micro;
  cone: { low: Micro; high: Micro };
}

export interface BookLevel {
  price: Micro;
  size: Units;
}
export interface BookResponse {
  series: Address;
  side: Side;
  market: Address | null;
  /** Best first, top 10 levels each. */
  bids: BookLevel[];
  asks: BookLevel[];
  last: Micro | null;
  spread: Micro | null;
  updatedTs: Ts;
  /** true = the market is open (Phoenix Seat Manager): anyone can post resting limit orders here. */
  openBook: boolean;
}

/** GET /v1/orders?owner= : the wallet's resting limit orders and fills waiting to be withdrawn. */
export interface OrdersResponse {
  orders: OpenOrderItem[];
  /** Proceeds of filled orders still inside a market (withdrawFills / cancelLimit moves them). */
  unsettled: UnsettledFunds[];
  /** Markets (series + side) where the wallet already holds a Phoenix seat: its next limit order
   *  there claims no seat and pays no seat deposit. */
  seats: { series: Address; side: Side }[];
}
export interface OpenOrderItem {
  /** "b-<ticks>-<seq>" / "a-<ticks>-<seq>": pass to cancelLimit({ orders: [id] }). */
  id: string;
  series: Address;
  gpu: GpuId;
  month: number;
  /** Which token. */
  side: Side;
  /** buy = resting bid (tUSD locked), sell = resting ask (tokens locked). */
  way: "buy" | "sell";
  price: Micro;
  /** Remaining size (base units). */
  q: Units;
}
export interface UnsettledFunds {
  series: Address;
  side: Side;
  /** tUSD from filled sells (micro-dollars). */
  usd: Micro;
  /** Tokens from filled buys (base units). */
  q: Units;
}

export interface TradeItem {
  ts: Ts;
  price: Micro;
  size: Units;
  takerSide: TakerSide;
  signature: Signature;
}

// ---------------------------------------------------------------------------
// Wallet views

export interface PositionItem {
  address: Address;
  series: Address;
  gpu: GpuId;
  owner: Address;
  id: string; // u64
  nonce: string; // u64
  side: Side;
  q: Units;
  paid: Micro;
  owed: Micro;
  claimable: Micro;
  /** true: the keeper pays it out every day (claim_many). false: the owner collects. */
  daily: boolean;
  closed: boolean;
  payee: Address;
  rentPayer: Address;
  openedK: number;
  nextPayTs: Ts | null;
}

export interface IntentItem {
  address: Address;
  owner: Address;
  series: Address;
  gpu: GpuId;
  nonce: string;
  positionNonce: string;
  side: Side;
  q: Units;
  triggerKind: TriggerKind;
  triggerValue: Micro;
  maxPrice: Micro;
  daily: boolean;
  expiry: Ts;
  createdDay: DayId;
  escrow: Micro;
  state: IntentState;
  executedSignature?: Signature;
}

export interface ActivityItem {
  id: string;
  type: ActivityType;
  ts: Ts;
  signature: Signature | null;
  actor: Address | null;
  actorLabel: string | null;
  summary: string;
  amount?: Micro;
  gpu?: GpuId;
  series?: Address;
}

export interface StatsResponse {
  wallets: number;
  positions: number;
  paidOutTotal: Micro;
  fixesPosted: number;
  intentsExecuted: number;
  agentTrades: number;
  excludesOurAddresses: true;
  asOf: Ts;
}

// ---------------------------------------------------------------------------
// Learn

export interface LearnChip {
  chip: string;
  /** Non-null only for GPUs embr lists. */
  gpuId: RealGpuId | null;
  clouds: string[];
  source: string;
  sourceUrl: string;
  asOf: string; // YYYY-MM-DD
  confidence: "confirmed" | "reported";
}
export interface LearnLab {
  lab: string;
  displayName: string;
  hero: boolean;
  heroOrder: number;
  models: string[];
  chips: LearnChip[];
}
export interface WhoRunsOnWhat {
  asOf: string;
  labs: LearnLab[];
}

export interface NewsItem {
  id: string;
  date: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  gpus: RealGpuId[];
  /** Optional: the publisher's own share-preview image (og:image), hotlinked from their site. */
  image?: string;
}

/** GET /v1/learn/labs: who each lab is, in plain words (keyed by `lab` of who-runs-on-what). */
export interface LabAbout {
  lab: string;
  /** two plain sentences: the model first, then the company */
  about: string;
  founded: string;
  based: string;
  ledBy: string;
  people: string;
  site: string;
  /** newest first; `out` is "Mon YYYY", or "" when the month is not published */
  models: { name: string; out: string }[];
  sources: { name: string; url: string }[];
}
export interface LabsAbout {
  asOf: string;
  labs: LabAbout[];
}

/** GET /v1/learn/updated: when each Learn file was last checked. */
export interface LearnUpdated {
  /** ISO UTC time the news was last checked (the newest story's date at 00:00Z if never) */
  news: string;
  whoRunsOnWhat: string;
  labs: string;
}

export interface ComputeChainMarket {
  symbol: string;
  name: string;
  mark: Micro;
  /** Signed percent as a decimal string, e.g. "-1.42". */
  change24h: string;
  /** Signed annualized funding percent as a decimal string. Negative = shorts pay longs. */
  fundingAnnualPct: string;
  /** What a $1,000 position pays (or earns) per day at this funding, micro-dollars, unsigned. */
  per1000PerDay: Micro;
  payer: FundingPayer;
  sentence: string;
}
export interface TwoWaysRow {
  venue: "embr" | "phoenix";
  title: string;
  line: string;
  href: string;
}
export interface ComputeChainResponse {
  asOf: Ts;
  marketOpen: boolean;
  weekendNote?: string;
  markets: ComputeChainMarket[];
  twoWays: TwoWaysRow[];
  credit: string;
}

// ---------------------------------------------------------------------------
// Forecasts (last in, first cut)

export interface ForecastItem {
  id: string;
  gpu: GpuId;
  question: string;
  strike: Micro;
  compare: TriggerKind; // "above" | "below"
  resolveDay: DayId;
  closeTs: Ts;
  /** Price of one Yes / No share in micro-dollars (pays $1 if right). */
  yesPrice: Micro;
  noPrice: Micro;
  liquidityUsd: Micro;
  state: ForecastState;
  outcome: ForecastOutcome | null;
  settleSignature: Signature | null;
}

// ---------------------------------------------------------------------------
// Agent

export interface AgentPairRequest {
  owner: Address;
}
export interface AgentPairResponse {
  agentPubkey: Address;
  pairingId: string;
  mcpUrl: string;
}

export interface AllowanceItem {
  address: Address;
  owner: Address;
  agent: Address;
  agentLabel: string;
  /** Total budget escrowed at creation. */
  budget: Micro;
  spent: Micro;
  /** Unspent escrow still held by the program (exec_usd). */
  escrow: Micro;
  capPerTrade: Micro;
  tradesPerDay: number;
  tradesToday: number;
  dayStartTs: Ts;
  endTs: Ts;
  revoked: boolean;
  createdTs: Ts;
  state: AllowanceState;
  pendingApprovals: string[];
}

export interface ApprovalItem {
  id: Address;
  owner: Address;
  agent: Address;
  series: Address;
  gpu: GpuId;
  side: Side;
  q: Units;
  maxPrice: Micro;
  daily: boolean;
  reason: string;
  expiresTs: Ts;
  state: ApprovalState;
  preview: TradePreview;
}

// ---------------------------------------------------------------------------
// Previews (returned by client preview functions and by POST /v1/preview)

export interface TradePreview {
  ok: boolean;
  /** Set when ok is false. */
  error?: ErrorCode;
  venue: Venue;
  /** Volume-weighted fill price per token. */
  avgPrice: Micro;
  worstPrice: Micro;
  bestPrice: Micro;
  /** (worst - best) / best in basis points. */
  slippageBps: number;
  feeUsd: Micro;
  /** Most the book can fill right now (base units). */
  maxFillable: Units;
  /** Total tUSD paid (buy) or received (sell, as a positive number). */
  cost: Micro;
  maxLoss: Micro;
  /** Signed net result for the whole month in the best / worst case. */
  bestCase: Micro;
  worstCase: Micro;
  /** Estimated pay per day at today's index value (daily positions), micro-dollars. */
  dailyPayEstimate: Micro;
  /** What a daily position pays straight back in the same transaction: the days of the month
   *  already settled (series.owed at the synced series). 0 when not daily. Net cost = cost - paidNow. */
  paidNow: Micro;
  /** Refundable rent (Position, ATAs) shown separately. */
  rentLamports: Lamports;
  networkFeeLamports: Lamports;
}

export interface ExitPreview {
  ok: boolean;
  error?: ErrorCode;
  venue: Venue;
  proceeds: Micro;
  repay: Micro;
  net: Micro;
  needsUsd?: Micro;
  rentLamports: Lamports;
  networkFeeLamports: Lamports;
}

export interface IntentPreview {
  ok: boolean;
  error?: ErrorCode;
  escrowUsd: Micro;
  refundOnExecute: Micro;
  refundOnExpiry: Micro;
  expiryTs: Ts;
  rentLamports: Lamports;
  networkFeeLamports: Lamports;
}

export interface ForecastPreview {
  ok: boolean;
  error?: ErrorCode;
  side: ForecastSide;
  amountUsd: Micro;
  shares: Units;
  avgPrice: Micro;
  maxPayout: Micro;
  priceImpactBps: number;
  rentLamports: Lamports;
  networkFeeLamports: Lamports;
}

export type PreviewRequest =
  | { kind: "trade"; series: Address; side: Side; action: "buy" | "sell"; q: Units; daily?: boolean; /** the wallet that would sign: its existing token accounts are not counted as new rent */ owner?: Address }
  | { kind: "exit"; position: Address; owner: Address }
  | { kind: "intent"; series: Address; side: Side; q: Units; maxPrice: Micro; expiry: Ts; owner?: Address }
  | { kind: "forecast"; id: string; side: ForecastSide; amountUsd: Micro };
export type PreviewResponse = TradePreview | ExitPreview | IntentPreview | ForecastPreview;

// ---------------------------------------------------------------------------
// Ops

export interface HealthResponse {
  ok: boolean;
  mock: boolean;
  now: Ts;
}
export interface StatusResponse {
  ok: boolean;
  lastFix: Partial<Record<GpuId, { day: DayId; writer: Writer; postedTs: Ts }>>;
  sseClients: number;
  rpcCreditsUsed: number | null;
  now: Ts;
}

// ---------------------------------------------------------------------------
// SSE: GET /v1/stream?wallet=&since=
// Every data frame is one JSON object { type, ts, slot, signature, ...payload }.
// The SSE `id:` is "slot:signature:n". No `event:` name is set, so EventSource.onmessage gets all.

interface SseBase {
  ts: Ts;
  slot: number;
  signature: Signature | null;
}
type Ev<T extends string, P> = SseBase & { type: T } & P;

export type SseEvent =
  | Ev<"fix_posted", { gpu: GpuId; day: DayId; value: Micro; status: FixStatus; n: number; fresh: number; late: boolean; evidenceHash: string; writer: Writer }>
  | Ev<"fix_carried", { gpu: GpuId; day: DayId; value: Micro }>
  | Ev<"quote_updated", { series: Address; bid: Micro; ask: Micro; validUntil: Ts }>
  | Ev<"book_updated", { series: Address; side: Side; bestBid: Micro | null; bestAsk: Micro | null }>
  | Ev<"series_listed", { series: Address; gpu: GpuId; month: MonthIndex; floor: Micro; cap: Micro; bandGrade: BandGrade }>
  | Ev<"markets_set", { series: Address; longMarket: Address; shortMarket: Address }>
  | Ev<"fix_applied", { series: Address; k: number; day: DayId; x: Micro; forced: boolean }>
  | Ev<"series_settled", { series: Address; s: Micro; longValue: Micro; shortValue: Micro }>
  | Ev<"bought", { series: Address; side: Side; owner: Address; q: Units; price: Micro; cost: Micro; daily: boolean; venue: Venue; position?: Address }>
  | Ev<"sold", { series: Address; side: Side; owner: Address; q: Units; price: Micro; proceeds: Micro; daily: boolean; venue: Venue; position?: Address }>
  /** A wallet's own Phoenix limit order (Pro). `usd` is signed (+ = into the wallet). `filledNow`:
   *  hours a buy took at once; 0 for a sell (its take is the money in `usd`). */
  | Ev<"order_placed", { series: Address; side: Side; owner: Address; way: "buy" | "sell"; price: Micro; q: Units; filledNow: Units; usd: Micro }>
  | Ev<"order_cancelled", { series: Address; side: Side; owner: Address; base: Units; usd: Micro }>
  | Ev<"fills_withdrawn", { series: Address; side: Side; owner: Address; base: Units; usd: Micro }>
  | Ev<"position_opened", { series: Address; position: Address; owner: Address; side: Side; q: Units; paidNow: Micro; daily: boolean }>
  | Ev<"claimed", { series: Address; position: Address; payee: Address; amount: Micro; owedTotal: Micro }>
  | Ev<"unstreamed", { series: Address; position: Address; owner: Address; q: Units; repaid: Micro }>
  | Ev<"pair_minted", { series: Address; owner: Address; q: Units; amount: Micro }>
  | Ev<"pair_redeemed", { series: Address; owner: Address; q: Units; amount: Micro }>
  | Ev<"settled_tokens", { series: Address; owner: Address; side: Side; q: Units; amount: Micro }>
  | Ev<"intent_created", { intent: Address; owner: Address; series: Address }>
  | Ev<"intent_executed", { intent: Address; owner: Address; series: Address; price: Micro; q: Units; fixDay: DayId; fixValue: Micro; spent: Micro }>
  | Ev<"intent_cancelled", { intent: Address; owner: Address; series: Address }>
  | Ev<"intent_expired", { intent: Address; owner: Address; series: Address }>
  | Ev<"faucet_dripped", { wallet: Address; tusd: Micro; sol: Lamports }>
  | Ev<"demo_rollover", { gpu: GpuId; month: MonthIndex; series: Address }>
  | Ev<"allowance_created", { allowance: Address; owner: Address; agent: Address; budget: Micro }>
  | Ev<"allowance_revoked", { allowance: Address; owner: Address; agent: Address; refunded: Micro }>
  | Ev<"agent_trade", { allowance: Address; owner: Address; agent: Address; series: Address; side: Side; q: Units; price: Micro; cost: Micro; daily: boolean; position?: Address }>
  | Ev<"agent_refused", { allowance: Address; owner: Address; agent: Address; series: Address; side: Side; q: Units; reason: ErrorCode; detail: string }>
  | Ev<"agent_approval_needed", { approval: Address; allowance: Address; owner: Address; agent: Address; series: Address; side: Side; q: Units; maxPrice: Micro; reason: string; expiresTs: Ts; approveUrl: string }>
  | Ev<"approval_executed", { approval: Address; allowance: Address; owner: Address; cost: Micro }>
  | Ev<"forecast_bet", { id: string; owner: Address; side: ForecastSide; amountUsd: Micro; shares: Units }>
  | Ev<"forecast_settled", { id: string; outcome: ForecastOutcome; value: Micro }>
  /** Sent when `since` is older than the server's ring (500 events): refetch REST state. */
  | Ev<"resync", { reason: string }>;

export type SseEventType = SseEvent["type"];
/** Narrow an SseEvent by its type. */
export type SseEventOf<T extends SseEventType> = Extract<SseEvent, { type: T }>;

/** Event types every subscriber receives, with or without ?wallet=. */
export const PUBLIC_EVENT_TYPES: readonly SseEventType[] = [
  "fix_posted",
  "fix_carried",
  "quote_updated",
  "book_updated",
  "series_listed",
  "markets_set",
  "fix_applied",
  "series_settled",
  "demo_rollover",
  "forecast_settled",
  "resync",
];

// ---------------------------------------------------------------------------
// Mock only: POST /v1/mock/action (VITE_EMBR_MOCK=1). Names match the client actions.

export type MockAction =
  | { type: "lockCost"; owner: Address; series: Address; q: Units; maxPrice?: Micro; payee?: Address }
  | { type: "lockIncome"; owner: Address; series: Address; q: Units; maxPrice?: Micro; payee?: Address }
  | { type: "buyLong" | "buyShort"; owner: Address; series: Address; q: Units; maxPrice?: Micro; daily?: boolean; payee?: Address }
  | { type: "sellLong" | "sellShort"; owner: Address; series: Address; q: Units; minPrice?: Micro }
  | { type: "placeLimit"; owner: Address; series: Address; side: Side; way: "buy" | "sell"; q: Units; price: Micro; postOnly?: boolean }
  | { type: "cancelLimit"; owner: Address; series: Address; side: Side; orders?: string[] }
  | { type: "withdrawFills"; owner: Address; series: Address; side: Side }
  | { type: "streamOut"; owner: Address; series: Address; side: Side; q: Units; payee?: Address; daily?: boolean }
  | { type: "exitPosition"; owner: Address; position: Address }
  | { type: "collect"; owner: Address; position: Address }
  | { type: "setPayout"; owner: Address; position: Address; payee: Address }
  | { type: "mintPair" | "redeemPair"; owner: Address; series: Address; q: Units }
  | { type: "settleTokens"; owner: Address; series: Address; side: Side; q: Units }
  | { type: "createIntent"; owner: Address; series: Address; side: Side; q: Units; triggerKind: TriggerKind; triggerValue: Micro; maxPrice: Micro; daily?: boolean; expiry: Ts }
  | { type: "cancelIntent"; owner: Address; intent: Address }
  | { type: "executeIntent"; intent: Address }
  | { type: "createAgentAllowance"; owner: Address; agent: Address; budget: Micro; capPerTrade: Micro; tradesPerDay: number; endTs: Ts }
  | { type: "updateAgentAllowance"; owner: Address; allowance: Address; budget?: Micro; capPerTrade?: Micro; tradesPerDay?: number; endTs?: Ts }
  | { type: "revokeAgentAllowance"; owner: Address; allowance: Address }
  | { type: "agentTrade"; allowance: Address; series: Address; side: Side; q: Units; maxPrice: Micro; daily?: boolean }
  | { type: "approveAgentTrade"; owner: Address; approval: Address }
  | { type: "betForecast"; owner: Address; id: string; side: ForecastSide; amountUsd: Micro }
  | { type: "settleForecast"; id: string }
  | { type: "redeemForecast"; owner: Address; id: string };

export type MockActionType = MockAction["type"];

export interface MockActionOk {
  ok: true;
  signature: Signature;
  /** Addresses created by the action (position, intent, allowance, approval), when any. */
  created?: Address;
  /** The SSE events this action emitted, in order. */
  events: SseEventType[];
}
export interface MockActionErr {
  ok: false;
  error: ErrorCode;
  message?: string;
}
export type MockActionResponse = MockActionOk | MockActionErr;
