// The mock world: in-memory state seeded from the fixture rules, the route views, the mock
// actions and the scripted demo day. Used by the mock server (src/mock/app.ts) and by the
// fixture generator (scripts/gen-fixtures.ts), so fixtures and mock responses are the same data.
import type {
  ActivityItem,
  ApiErrorBody,
  ActivityType,
  AgentPairResponse,
  AllowanceItem,
  AllowanceState,
  ApprovalItem,
  ApprovalState,
  BandGrade,
  BookLevel,
  BookResponse,
  OpenOrderItem,
  OrdersResponse,
  ComputeChainResponse,
  ConfigResponse,
  ErrorCode,
  ExitPreview,
  ExplainResponse,
  FaucetRequest,
  FaucetResponse,
  FixStatus,
  ForecastItem,
  ForecastOutcome,
  ForecastPreview,
  ForecastSide,
  ForecastState,
  GpuId,
  HoldingsResponse,
  IndexHistory,
  IndexToday,
  IntentItem,
  IntentPreview,
  IntentState,
  MethodResponse,
  MockAction,
  MockActionResponse,
  NewsItem,
  PositionItem,
  PreviewRequest,
  PreviewResponse,
  QuotesResponse,
  RealGpuId,
  SeriesDetail,
  SeriesItem,
  SeriesStatus,
  Side,
  SseEvent,
  SseEventType,
  StatsResponse,
  StatusResponse,
  TradeItem,
  TradePreview,
  TriggerKind,
  WhoRunsOnWhat,
  Writer,
} from "@embr/client/src/types";
import { PUBLIC_EVENT_TYPES } from "@embr/client/src/types";
import {
  CLIENT_VERSION,
  CRE_COPY,
  DEMO_DAY_SECS,
  EXPLORER_ADDRESS,
  EXPLORER_MARKET,
  EXPLORER_TX,
  PHOENIX_PROGRAM_ID,
  PROGRAM_ID,
  CONTRACT_VERSION,
  SSE_RING,
} from "@embr/client/src/constants";
import { isoDate, monthLabel, usd, gpuHours, dayLabel } from "@embr/client/src/format";
import { centRound as roundToTick, daysIn, firstDayOf, monthIndex } from "@embr/client/src/math";
import { dailyPay, payoutBounds } from "@embr/client/src/previews";
import { gpuLabel, tokenName, tokenSymbol } from "@embr/client/src/registry";
import { absMicro, intentClosedSummary, intentSummary, isOwnPrice, orderClosedSummary, orderPlacedSummary, unstreamSummary } from "../activity-text";
import { CLOUDS, COMPUTE_CHAIN, LABS, METHOD_TEXT, NEWS, TWO_WAYS } from "./content";
import {
  P_MAX,
  TICK,
  TRADE_LOT,
  U,
  bandFromSum5,
  clamp,
  coneBounds as cone,
  fairValue as fairLong,
  owed,
  settleValue,
  type SeriesMath,
} from "@embr/client/src/math";
import {
  addr,
  ceilDiv,
  hex32,
  maxB,
  medianFix,
  minB,
  randInt,
  rng,
  s,
  sig,
  statusFromN,
  usdToMicro,
  tokensToUnits,
} from "./util";

// ---------------------------------------------------------------------------
// Fixed fixture parameters

/** The instant every fixture file is rendered at: Mon Dec 7 2026 09:00 UTC. */
export const FIXTURE_NOW = Date.UTC(2026, 11, 7, 9, 0, 0) / 1000;
/** The wallet whose holdings, positions and intents fill the fixture files. */
export const FIXTURE_OWNER = addr("wallet:fixture-owner");
export const FIXTURE_AGENT = addr("agent:claude-mcp");
export const KEEPER = addr("embr:standby-keeper");
export const CRE_FORWARDER = addr("chainlink:cre-forwarder");
export const USD_MINT = addr("mint:tusd");
const EVIDENCE_BASE = "https://files.embr.s0nderlabs.com/evidence";
const WEB_BASE = "https://embr.s0nderlabs.com";
const MCP_URL = "https://api.embr.s0nderlabs.com/mcp";

const REAL_FIRST_DAY = 20793; // Dec 6 2026
const DEMO_EPOCH_DAY = 20788; // Dec 1 2026: the dH100 demo replays December on a 10-minute day
const DEMO_START_K = 12;
const GRACE_SECS = 7200;
const POSITION_RENT = 2_540_400n;
const ATA_RENT = 2_039_280n;
const INTENT_RENT = 2_317_680n;
const ALLOWANCE_RENT = 1_976_640n;
const NETWORK_FEE = 15_000n;
const FAUCET_TUSD = 1_000n * U;
const FAUCET_SOL = 50_000_000n;
const FAUCET_COOLDOWN = 3600;
const START_VALUE: Record<RealGpuId, number> = { H100: 4.59, H200: 5.4, B200: 7.7 };

type Ev = SseEvent extends infer E ? (E extends SseEvent ? Omit<E, "ts" | "slot" | "signature"> : never) : never;

// ---------------------------------------------------------------------------
// Internal state

interface CloudPrice {
  cloud: string;
  label: string;
  url: string;
  price: bigint | null;
  state: "ok" | "beside";
  inMedian: boolean;
}
interface Fix {
  day: number;
  value: bigint;
  status: FixStatus;
  writer: Writer;
  n: number;
  /** n minus held-over values; the mock never holds a value over, so fresh === n. */
  fresh: number;
  late: boolean;
  postedTs: number;
  signature: string;
  evidenceHash: string;
  clouds: CloudPrice[];
}
interface Gpu {
  id: GpuId;
  realId: RealGpuId;
  demo: boolean;
  label: string;
  daySecs: number;
  epochTs: number;
  epochDay: number;
  methodHash: string;
  firstDay: number;
  nextDay: number;
  fixes: Map<number, Fix>;
  seeded: { day: number; value: bigint }[];
  gaps: { from: number; to: number }[];
}
interface Level {
  price: bigint;
  size: bigint;
}
interface Book {
  bids: Level[];
  asks: Level[];
  last: bigint | null;
  updatedTs: number;
}
interface SFix {
  k: number;
  day: number;
  x: bigint;
  c: bigint;
  forced: boolean;
  status: FixStatus;
  writer: Writer | null;
}
interface Series {
  address: string;
  gpu: GpuId;
  realGpu: RealGpuId;
  demo: boolean;
  month: number;
  startDay: number;
  n: number;
  startTs: number;
  daySecs: number;
  floor: bigint;
  cap: bigint;
  x0: bigint;
  bandGrade: BandGrade;
  k: number;
  s: bigint;
  lastX: bigint | null;
  longMint: string;
  shortMint: string;
  vault: string;
  markets: { long: string; short: string };
  fixes: SFix[];
  books: { long: Book; short: Book };
  trades: { long: TradeItem[]; short: TradeItem[] };
  quotePostedTs: number;
  nextPositionId: bigint;
}
interface Position {
  address: string;
  series: string;
  owner: string;
  payee: string;
  rentPayer: string;
  id: bigint;
  nonce: bigint;
  side: Side;
  daily: boolean;
  closed: boolean;
  openedK: number;
  q: bigint;
  paid: bigint;
}
interface Wallet {
  owner: string;
  tusd: bigint;
  sol: bigint;
  bal: Map<string, { long: bigint; short: bigint }>;
  nextDripTs: number;
  forecasts: Map<string, { yes: bigint; no: bigint }>;
}
interface Intent {
  address: string;
  owner: string;
  series: string;
  nonce: bigint;
  positionNonce: bigint;
  side: Side;
  q: bigint;
  triggerKind: TriggerKind;
  triggerValue: bigint;
  maxPrice: bigint;
  daily: boolean;
  expiry: number;
  createdDay: number;
  escrow: bigint;
  state: IntentState;
  executedSignature?: string;
}
interface Allowance {
  address: string;
  owner: string;
  agent: string;
  agentLabel: string;
  budget: bigint;
  spent: bigint;
  escrow: bigint;
  capPerTrade: bigint;
  tradesPerDay: number;
  tradesToday: number;
  dayStartTs: number;
  endTs: number;
  revoked: boolean;
  createdTs: number;
}
interface Approval {
  id: string;
  allowance: string;
  owner: string;
  agent: string;
  series: string;
  side: Side;
  q: bigint;
  maxPrice: bigint;
  daily: boolean;
  reason: string;
  expiresTs: number;
  state: ApprovalState;
}
interface Forecast {
  id: string;
  gpu: GpuId;
  question: string;
  strike: bigint;
  compare: TriggerKind;
  resolveDay: number;
  closeTs: number;
  yes: bigint;
  liquidity: bigint;
  state: ForecastState;
  outcome: ForecastOutcome | null;
  settleSignature: string | null;
}

export interface StreamEntry {
  id: string;
  ev: SseEvent;
}
export interface Subscriber {
  wallet?: string;
  send(entry: StreamEntry): void;
}

export interface EngineOptions {
  /** Fixed clock (fixtures). When unset the engine follows the wall clock. */
  frozenNow?: number;
  /** Seconds per scripted demo day in the live mock (default 30). */
  tickSecs?: number;
  /** When true, unknown wallets start empty instead of being seeded like the fixture wallet. */
  emptyWallets?: boolean;
}

class ActionError extends Error {
  constructor(readonly code: ErrorCode, message?: string) {
    super(message ?? code);
  }
}
const fail = (code: ErrorCode, message?: string): never => {
  throw new ActionError(code, message);
};

const sideOf = (t: string): Side => (t.toLowerCase().includes("short") ? "short" : "long");
const other = (x: Side): Side => (x === "long" ? "short" : "long");
const cmp = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------

export class MockEngine {
  readonly opts: EngineOptions;
  readonly tickSecs: number;
  gpus = new Map<GpuId, Gpu>();
  series = new Map<string, Series>();
  positions = new Map<string, Position>();
  wallets = new Map<string, Wallet>();
  intents = new Map<string, Intent>();
  allowances = new Map<string, Allowance>();
  approvals = new Map<string, Approval>();
  forecasts = new Map<string, Forecast>();
  /** Newest first. `who` = wallets the item belongs to (empty for public items). */
  activityLog: { item: ActivityItem; who: string[] }[] = [];
  ring: StreamEntry[] = [];
  subscribers = new Set<Subscriber>();
  private slot = 0;
  private txCounter = 0;
  private r = rng(7);
  demoSeries = "";
  demoLastTickTs = 0;
  private pairings = 0;

  constructor(opts: EngineOptions = {}) {
    this.opts = opts;
    this.tickSecs = opts.tickSecs ?? 30;
    this.reset();
  }

  now(): number {
    return this.opts.frozenNow ?? Math.floor(Date.now() / 1000);
  }

  // =========================================================================
  // World building

  reset(): void {
    this.limitOrders.clear();
    this.seats.clear();
    this.limitSeq = 1n;
    this.gpus.clear();
    this.series.clear();
    this.positions.clear();
    this.wallets.clear();
    this.intents.clear();
    this.allowances.clear();
    this.approvals.clear();
    this.forecasts.clear();
    this.activityLog = [];
    this.ring = [];
    this.slot = 380_000_000;
    this.txCounter = 0;
    this.r = rng(7);
    const now = this.now();

    // Real indexes: seeded history (reference logger) + on-chain fixes from REAL_FIRST_DAY.
    const today = Math.floor(now / 86400);
    const lastPosted = now >= today * 86400 + 1800 ? today - 1 : today - 2;
    const firstDay = Math.min(REAL_FIRST_DAY, lastPosted);
    for (const id of ["H100", "H200", "B200"] as RealGpuId[]) {
      const g: Gpu = {
        id,
        realId: id,
        demo: false,
        label: id,
        daySecs: 86400,
        epochTs: 0,
        epochDay: 0,
        methodHash: hex32(`method:${id}:v1`),
        firstDay,
        nextDay: firstDay,
        fixes: new Map(),
        seeded: [],
        gaps: [],
      };
      this.gpus.set(id, g);
      const target = usdToMicro(START_VALUE[id]);
      // walk backwards from the latest posted value so the latest day equals the plan value
      const span = lastPosted - firstDay + 1 + 30;
      const vals: bigint[] = [];
      let v = target;
      const rr = rng(id.charCodeAt(1) * 31 + 5);
      for (let i = 0; i < span; i++) {
        vals.unshift(v);
        v = v + BigInt(randInt(rr, -4, 4)) * TICK;
      }
      for (let i = 0; i < 30; i++) {
        const day = firstDay - 30 + i;
        if (id === "H200" && (i === 11 || i === 12)) continue; // a 2-day gap in the reference log
        g.seeded.push({ day, value: vals[i]! });
      }
      if (id === "H200") g.gaps.push({ from: firstDay - 19, to: firstDay - 18 });
      for (let day = firstDay; day <= lastPosted; day++) {
        const value = vals[30 + (day - firstDay)]!;
        this.postFix(g, day, value, "cre", day * 86400 + 86400 + 1800 + 42, false);
      }
    }

    // Demo index dH100: December replayed on a 10-minute day.
    const dg: Gpu = {
      id: "dH100",
      realId: "H100",
      demo: true,
      label: "H100 demo",
      daySecs: DEMO_DAY_SECS,
      epochTs: now - DEMO_START_K * DEMO_DAY_SECS - 300,
      epochDay: DEMO_EPOCH_DAY,
      methodHash: hex32("method:H100:v1"),
      firstDay: DEMO_EPOCH_DAY,
      nextDay: DEMO_EPOCH_DAY,
      fixes: new Map(),
      seeded: [],
      gaps: [],
    };
    this.gpus.set("dH100", dg);
    // first demo fix must exist before listing (seeded band uses first_value)
    const demoVals = this.demoWalk(DEMO_START_K);
    this.postFix(dg, DEMO_EPOCH_DAY, demoVals[0]!, "cre", dg.epochTs + DEMO_DAY_SECS + 20, false);

    // Series: dH100 December 2026 (active, k = 12) and January 2027 for each real GPU (upcoming).
    const decDemo = this.listSeries("dH100", monthIndex(2026, 12));
    this.demoSeries = decDemo.address;
    for (let i = 1; i < DEMO_START_K; i++) {
      const writer: Writer = i % 5 === 4 ? "standby" : "cre";
      this.postFix(dg, DEMO_EPOCH_DAY + i, demoVals[i]!, writer, dg.epochTs + (i + 1) * DEMO_DAY_SECS + 20, false);
    }
    this.syncSeries(decDemo, false);
    // frozen (fixtures): the last demo day posted 5 minutes ago on the 600 s clock; live: at boot
    this.demoLastTickTs = this.opts.frozenNow !== undefined ? now - 300 : now;
    for (const id of ["H100", "H200", "B200"] as RealGpuId[]) this.listSeries(id, monthIndex(2027, 1));
    for (const se of this.series.values()) {
      this.requote(se, false);
      this.seedTrades(se);
    }

    // Forecasts (last in, first cut)
    this.addForecast("f-h100-jan31-5", "H100", "Will H100 be above $5.00 on Jan 31?", usdToMicro(5), "above", 20849, 20849 * 86400, usdToMicro(0.18), 2_500n * U);
    this.addForecast("f-b200-dec31-8", "B200", "Will B200 be below $8.00 on Dec 31?", usdToMicro(8), "below", 20818, 20818 * 86400, usdToMicro(0.64), 1_200n * U);
    this.addForecast("f-dh100-dec20-460", "dH100", "Demo: will H100 be above $4.60 on Dec 20 (demo clock)?", usdToMicro(4.6), "above", 20807, this.dayStart(dg, 20807), usdToMicro(0.52), 800n * U);
    const h100First = this.gpus.get("H100")!.firstDay;
    const settled = this.addForecast("f-h100-first-450", "H100", `Will H100 be above $4.50 on ${dayLabel(h100First, false)}?`, usdToMicro(4.5), "above", h100First, h100First * 86400, U, 900n * U);
    const fx = this.gpus.get("H100")!.fixes.get(h100First);
    if (fx) {
      settled.state = "settled";
      settled.outcome = fx.value > settled.strike ? "yes" : "no";
      settled.yes = settled.outcome === "yes" ? U : 0n;
      settled.settleSignature = sig("forecast-settle:f-h100-first-450");
    } else {
      settled.state = "closed";
    }

    // The fixture wallet and our own activity history.
    this.seedOwner(FIXTURE_OWNER);
    this.seedGlobalActivity();
    this.sortActivity();
  }

  private demoWalk(n: number): bigint[] {
    const rr = rng(4242);
    const out: bigint[] = [];
    let v = usdToMicro(4.59);
    for (let i = 0; i < n; i++) {
      out.push(v);
      v = v + BigInt(randInt(rr, -3, 3)) * TICK;
      if (v < usdToMicro(4.2)) v = usdToMicro(4.2);
      if (v > usdToMicro(5.1)) v = usdToMicro(5.1);
    }
    return out;
  }

  private dayStart(g: Gpu, day: number): number {
    return g.epochTs + (day - g.epochDay) * g.daySecs;
  }

  /** Cloud prices for a fix: the GPU's panel shifted so the in-median median equals `value`. */
  private cloudsFor(real: RealGpuId, value: bigint): CloudPrice[] {
    const listed = CLOUDS.filter((c) => c.price[real] !== undefined);
    const inMed = listed.filter((c) => !c.beside).map((c) => usdToMicro(c.price[real]!));
    const delta = value - medianFix(inMed);
    return listed.map((c) => ({
      cloud: c.cloud,
      label: c.label,
      url: c.url,
      price: usdToMicro(c.price[real]!) + delta,
      state: c.beside ? "beside" : "ok",
      inMedian: !c.beside,
    }));
  }

  private postFix(g: Gpu, day: number, value: bigint, writer: Writer, postedTs: number, emit: boolean): Fix {
    const clouds = this.cloudsFor(g.realId, value);
    const inMed = clouds.filter((c) => c.inMedian).map((c) => c.price!);
    const fixValue = medianFix(inMed);
    const n = inMed.length;
    const fresh = n;
    const sigLabel = `fix:${g.id}:${day}`;
    const fix: Fix = {
      day,
      value: fixValue,
      status: statusFromN(fresh),
      writer,
      n,
      fresh,
      late: false,
      postedTs,
      signature: sig(sigLabel),
      evidenceHash: hex32(`evidence:${g.id}:${day}`),
      clouds,
    };
    g.fixes.set(day, fix);
    g.nextDay = day + 1;
    if (emit) {
      fix.signature = this.nextSig();
      this.emitTx([
        { type: "fix_posted", gpu: g.id, day, value: s(fix.value), status: fix.status, n, fresh, late: false, evidenceHash: fix.evidenceHash, writer },
      ]);
    }
    return fix;
  }

  /** list_series: band per DESIGN.md section 5 (RULE / STALE / SEEDED). */
  private listSeries(gpuId: GpuId, month: number): Series {
    const g = this.gpus.get(gpuId)!;
    const A = firstDayOf(month - 1);
    const anchors = [1, 2, 3, 4, 5].map((i) => g.fixes.get(A - 6 + i));
    let sum5: bigint;
    let x0: bigint;
    let grade: BandGrade;
    if (anchors.every(Boolean)) {
      sum5 = anchors.reduce((a, f) => a + f!.value, 0n);
      x0 = anchors[4]!.value;
      grade = anchors.some((f) => f!.status === "carried") ? "stale" : "rule";
    } else {
      const first = g.fixes.get(g.firstDay)!;
      sum5 = 5n * first.value;
      x0 = first.value;
      grade = "seeded";
    }
    const { floor, cap } = bandFromSum5(sum5);
    const startDay = firstDayOf(month);
    const label = `series:${gpuId}:${month}`;
    const address = addr(label);
    const se: Series = {
      address,
      gpu: gpuId,
      realGpu: g.realId,
      demo: g.demo,
      month,
      startDay,
      n: daysIn(month),
      startTs: this.dayStart(g, startDay),
      daySecs: g.daySecs,
      floor,
      cap,
      x0,
      bandGrade: grade,
      k: 0,
      s: 0n,
      lastX: null,
      longMint: addr(`${label}:long-mint`),
      shortMint: addr(`${label}:short-mint`),
      vault: addr(`${label}:vault`),
      markets: { long: addr(`${label}:phoenix-long`), short: addr(`${label}:phoenix-short`) },
      fixes: [],
      books: { long: { bids: [], asks: [], last: null, updatedTs: 0 }, short: { bids: [], asks: [], last: null, updatedTs: 0 } },
      trades: { long: [], short: [] },
      quotePostedTs: 0,
      nextPositionId: 1n,
    };
    this.series.set(address, se);
    return se;
  }

  /** sync: apply every posted day of the month in order. */
  private syncSeries(se: Series, emit: boolean): void {
    const g = this.gpus.get(se.gpu)!;
    while (se.k < se.n) {
      const day = se.startDay + se.k;
      const fix = g.fixes.get(day);
      if (!fix) break;
      const c = clamp(fix.value, se.floor, se.cap);
      se.s += c;
      se.k += 1;
      se.lastX = fix.value;
      se.fixes.push({ k: se.k, day, x: fix.value, c, forced: false, status: fix.status, writer: fix.writer });
      if (emit) {
        this.emitTx([{ type: "fix_applied", series: se.address, k: se.k, day, x: s(fix.value), forced: false }]);
        if (se.k === se.n) {
          const N = BigInt(se.n);
          this.emitTx([
            { type: "series_settled", series: se.address, s: s(se.s), longValue: s(se.s / N), shortValue: s((N * se.cap - se.s) / N) },
          ]);
        }
      }
    }
  }

  private math(se: Series): SeriesMath {
    return { n: se.n, k: se.k, s: se.s, floor: se.floor, cap: se.cap, lastX: se.lastX ?? se.x0 };
  }

  /** The index value the series is quoted at: its last applied value, else the index's latest fix. */
  private xOf(se: Series): bigint {
    if (se.lastX !== null) return se.lastX;
    const g = this.gpus.get(se.gpu)!;
    return g.fixes.get(g.nextDay - 1)?.value ?? se.x0;
  }

  private statusOf(se: Series): SeriesStatus {
    if (se.k >= se.n) return "final";
    if (se.demo) return se.k > 0 || se.address === this.demoSeries ? "active" : "upcoming";
    return this.now() < se.startTs ? "upcoming" : "active";
  }

  private fairs(se: Series): { long: bigint; short: bigint } {
    const fl = fairLong(this.math(se), this.xOf(se));
    return { long: fl, short: se.cap - fl };
  }

  /** The keeper as Phoenix maker: 10 levels a side around fair, 2 ticks half-spread. */
  private requote(se: Series, emit: boolean): void {
    const now = this.now();
    const f = this.fairs(se);
    for (const side of ["long", "short"] as Side[]) {
      const book = se.books[side];
      if (se.k >= se.n) {
        book.bids = [];
        book.asks = [];
      } else {
        const mid = roundToTick(f[side]);
        book.asks = [];
        book.bids = [];
        for (let i = 0; i < 10; i++) {
          const ask = mid + (2n + BigInt(i)) * TICK;
          const bid = mid - (2n + BigInt(i)) * TICK;
          if (ask <= se.cap) book.asks.push({ price: ask, size: tokensToUnits(randInt(this.r, 5, 60)) });
          if (bid >= TICK) book.bids.push({ price: bid, size: tokensToUnits(randInt(this.r, 5, 60)) });
        }
      }
      book.updatedTs = now;
      if (emit) {
        this.emitTx([
          { type: "book_updated", series: se.address, side, bestBid: book.bids[0] ? s(book.bids[0].price) : null, bestAsk: book.asks[0] ? s(book.asks[0].price) : null },
        ]);
      }
    }
    se.quotePostedTs = now;
    if (emit) {
      const q = this.quoteOf(se);
      this.emitTx([
        { type: "quote_updated", series: se.address, bid: q.bid, ask: q.ask, validUntil: q.validUntil },
      ]);
    }
  }

  private seedTrades(se: Series): void {
    const now = this.now();
    const f = this.fairs(se);
    for (const side of ["long", "short"] as Side[]) {
      const list: TradeItem[] = [];
      const rr = rng(se.address.charCodeAt(3) * 13 + (side === "long" ? 1 : 2));
      for (let i = 0; i < 18; i++) {
        const buy = rr() < 0.55;
        const price = roundToTick(f[side]) + (buy ? 2n : -2n) * TICK + BigInt(randInt(rr, -3, 3)) * TICK;
        list.push({
          ts: now - (i + 1) * randInt(rr, 300, 2400),
          price: s(price),
          size: s(tokensToUnits(randInt(rr, 1, 80))),
          takerSide: buy ? "buy" : "sell",
          signature: sig(`trade:${se.address}:${side}:${i}`),
        });
      }
      se.trades[side] = list.sort((a, b) => b.ts - a.ts);
      se.books[side].last = BigInt(list[0]!.price);
    }
  }

  private addForecast(id: string, gpu: GpuId, question: string, strike: bigint, compare: TriggerKind, resolveDay: number, closeTs: number, yes: bigint, liquidity: bigint): Forecast {
    const f: Forecast = { id, gpu, question, strike, compare, resolveDay, closeTs, yes, liquidity, state: "open", outcome: null, settleSignature: null };
    this.forecasts.set(id, f);
    return f;
  }

  // ---- wallets

  wallet(owner: string): Wallet {
    let w = this.wallets.get(owner);
    if (!w) {
      if (this.opts.emptyWallets) {
        w = { owner, tusd: 0n, sol: 0n, bal: new Map(), nextDripTs: 0, forecasts: new Map() };
        this.wallets.set(owner, w);
      } else {
        this.seedOwner(owner);
        this.sortActivity();
        w = this.wallets.get(owner)!;
      }
    }
    return w;
  }

  private bal(w: Wallet, series: string): { long: bigint; short: bigint } {
    let b = w.bal.get(series);
    if (!b) w.bal.set(series, (b = { long: 0n, short: 0n }));
    return b;
  }

  private realSeries(gpu: RealGpuId): Series {
    return [...this.series.values()].find((x) => x.gpu === gpu && !x.demo && x.k < x.n)!;
  }

  private sAt(se: Series, k: number): bigint {
    return se.fixes.slice(0, k).reduce((a, f) => a + f.c, 0n);
  }

  /** Seed a wallet like the fixture wallet: balances, positions, intents, an agent pocket, history. */
  private seedOwner(owner: string): void {
    const now = this.now();
    const demo = this.series.get(this.demoSeries)!;
    const h100 = this.realSeries("H100");
    const b200 = this.realSeries("B200");
    const w: Wallet = { owner, tusd: 2_450n * U, sol: 980_000_000n, bal: new Map(), nextDripTs: now - 3600, forecasts: new Map() };
    this.wallets.set(owner, w);
    this.bal(w, h100.address).long = tokensToUnits(20);
    this.bal(w, b200.address).short = tokensToUnits(5);
    this.bal(w, demo.address).long = tokensToUnits(10);
    w.forecasts.set("f-h100-jan31-5", { yes: 50n * U, no: 0n });

    const mkPos = (se: Series, side: Side, q: bigint, openedKWanted: number, daily: boolean, closed = false, payee = owner): Position => {
      // a wallet seeded early in a fresh demo month cannot have opened past today's k
      const openedK = Math.min(openedKWanted, se.k);
      const id = se.nextPositionId++;
      const nonce = 1_700_000n + id * 7n;
      const address = addr(`pos:${se.address}:${owner}:${nonce}`);
      const atOpen = owed({ ...this.math(se), k: openedK, s: this.sAt(se, openedK) }, side, q);
      const p: Position = { address, series: se.address, owner, payee, rentPayer: owner, id, nonce, side, daily, closed, openedK, q, paid: atOpen };
      // daily positions are paid every day by the keeper: paid is current
      if (daily && !closed) p.paid = owed(this.math(se), side, q);
      this.positions.set(address, p);
      const opened = this.dayStart(this.gpus.get(se.gpu)!, se.startDay + openedK) + 60;
      const ts = opened < now ? opened : now - 26 * 3600 + Number(id) * 60; // upcoming month: bought ahead
      this.log({ owner, type: "position_opened", ts, sigLabel: `open:${address}`, actor: owner, summary: `${side === "long" ? "Locked a cost" : "Locked an income"}: ${gpuHours(s(q))} of ${this.seriesLabel(se)}`, amount: s(atOpen), gpu: se.gpu, series: se.address });
      return p;
    };
    mkPos(demo, "long", tokensToUnits(100), 3, true);
    mkPos(demo, "short", tokensToUnits(40), 8, false);
    mkPos(h100, "long", tokensToUnits(250), 0, true);
    const closed = mkPos(demo, "long", tokensToUnits(15), 1, false, true);
    const closedK = Math.min(6, demo.k);
    closed.paid = owed({ ...this.math(demo), k: closedK, s: this.sAt(demo, closedK) }, "long", closed.q);

    // Intents: two open, one executed, one cancelled.
    const mkIntent = (se: Series, side: Side, q: bigint, kind: TriggerKind, trig: number, maxP: number, daily: boolean, state: IntentState, expiryIn: number): Intent => {
      const nonce = BigInt(900_000 + this.intents.size + 1);
      const address = addr(`intent:${owner}:${nonce}`);
      const maxPrice = usdToMicro(maxP);
      const g = this.gpus.get(se.gpu)!;
      const it: Intent = {
        address, owner, series: se.address, nonce, positionNonce: nonce + 1n, side, q, triggerKind: kind, triggerValue: usdToMicro(trig), maxPrice,
        daily, expiry: now + expiryIn, createdDay: g.nextDay - 1, escrow: state === "open" ? ceilDiv(maxPrice * q, U) : 0n, state,
      };
      if (state === "executed") it.executedSignature = sig(`intent-exec:${address}`);
      this.intents.set(address, it);
      this.log({ owner, type: "intent_created", ts: now - 7200 - this.intents.size * 600, sigLabel: `intent:${address}`, actor: owner, summary: this.intentSentence(it), amount: s(ceilDiv(maxPrice * q, U)), gpu: se.gpu, series: se.address });
      if (state === "executed") this.log({ owner, type: "intent_executed", ts: now - 3000, sigLabel: `intent-exec:${address}`, actor: KEEPER, actorLabel: "embr keeper", summary: intentClosedSummary("executed", isOwnPrice(it), this.seriesLabel(se), usd, { hours: gpuHours(s(q)), side: it.side, daily: it.daily, cap: se.cap }), gpu: se.gpu, series: se.address });
      if (state === "cancelled") this.log({ owner, type: "intent_cancelled", ts: now - 2400, sigLabel: `intent-cancel:${address}`, actor: owner, summary: intentClosedSummary("cancelled", isOwnPrice(it), this.seriesLabel(se), usd), gpu: se.gpu, series: se.address });
      return it;
    };
    mkIntent(h100, "long", tokensToUnits(50), "below", 4.4, 4.5, true, "open", 21 * 86400);
    mkIntent(demo, "short", tokensToUnits(20), "above", 4.8, 4.7, true, "open", 6 * 3600);
    mkIntent(demo, "long", tokensToUnits(30), "below", 4.55, 4.65, true, "executed", 0);
    mkIntent(h100, "short", tokensToUnits(10), "above", 5.2, 4.2, false, "cancelled", 0);

    // Agent pocket with one pending approval.
    const agent = owner === FIXTURE_OWNER ? FIXTURE_AGENT : addr(`agent:${owner}`);
    const al: Allowance = {
      address: addr(`allowance:${owner}:${agent}`), owner, agent, agentLabel: "Claude (MCP)",
      budget: 500n * U, spent: usdToMicro(92.1), escrow: 500n * U - usdToMicro(92.1), capPerTrade: 100n * U,
      tradesPerDay: 3, tradesToday: 1, dayStartTs: Math.floor(now / 86400) * 86400, endTs: now + 7 * 86400, revoked: false, createdTs: now - 86400,
    };
    this.allowances.set(al.address, al);
    this.log({ owner, type: "allowance_created", ts: al.createdTs, sigLabel: `allowance:${al.address}`, actor: owner, summary: `Gave Claude (MCP) a $500.00 pocket: $100.00 a trade, 3 trades a day`, amount: s(al.budget) });
    this.log({ owner, type: "agent_trade", ts: now - 5400, sigLabel: `agent-trade:${al.address}:1`, actor: agent, actorLabel: "Claude (MCP)", summary: `Agent locked 20 GPU-hours of ${this.seriesLabel(demo)} for $92.10`, amount: s(usdToMicro(92.1)), gpu: demo.gpu, series: demo.address });
    const ap: Approval = {
      id: addr(`approval:${al.address}:1`), allowance: al.address, owner, agent, series: h100.address, side: "long", q: tokensToUnits(60),
      maxPrice: usdToMicro(4.7), daily: true, reason: "This trade costs about $277, above your $100.00 cap per trade.", expiresTs: now + 900, state: "pending",
    };
    this.approvals.set(ap.id, ap);
    this.log({ owner, type: "agent_approval_needed", ts: now - 120, sigLabel: `approval:${ap.id}`, actor: agent, actorLabel: "Claude (MCP)", summary: `Claude (MCP) asks to lock 60 GPU-hours of ${this.seriesLabel(h100)}: tap to approve`, gpu: h100.gpu, series: h100.address });

    this.log({ owner, type: "faucet_dripped", ts: now - 2 * 86400, sigLabel: `faucet:${owner}`, actor: owner, summary: "Got $1,000.00 test dollars and 0.05 SOL", amount: s(FAUCET_TUSD) });
    this.log({ owner, type: "claimed", ts: now - 300, sigLabel: `claim:${owner}:demo`, actor: KEEPER, actorLabel: "embr keeper", summary: `Paid today: ${usd(s(owed(this.math(demo), "long", tokensToUnits(100)) - owed({ ...this.math(demo), k: demo.k - 1, s: this.sAt(demo, demo.k - 1) }, "long", tokensToUnits(100))))} on ${this.seriesLabel(demo)}`, gpu: demo.gpu, series: demo.address });
  }

  private seedGlobalActivity(): void {
    for (const g of this.gpus.values()) {
      const days = [...g.fixes.keys()].sort((a, b) => b - a).slice(0, g.demo ? 4 : 2);
      for (const d of days) {
        const f = g.fixes.get(d)!;
        this.activityLog.push({
          who: [],
          item: {
            id: `act:fix:${g.id}:${d}`, type: "fix_posted", ts: f.postedTs, signature: f.signature,
            actor: f.writer === "cre" ? CRE_FORWARDER : KEEPER, actorLabel: f.writer === "cre" ? "Chainlink CRE" : "embr standby keeper",
            summary: `${g.label} price for ${dayLabel(d, false)}: ${usd(s(f.value))} per GPU-hour`, amount: s(f.value), gpu: g.id,
          },
        });
      }
    }
    for (const se of this.series.values()) {
      this.activityLog.push({
        who: [],
        item: {
          id: `act:list:${se.address}`, type: "series_listed", ts: Math.min(this.now() - 3 * 3600, se.startTs - 86400), signature: sig(`list:${se.address}`),
          actor: KEEPER, actorLabel: "embr keeper", summary: `${this.seriesLabel(se)} listed: floor ${usd(s(se.floor))}, cap ${usd(s(se.cap))}`, gpu: se.gpu, series: se.address,
        },
      });
    }
  }

  private sortActivity(): void {
    this.activityLog.sort((a, b) => b.item.ts - a.item.ts || a.item.id.localeCompare(b.item.id));
    if (this.activityLog.length > 2000) this.activityLog.length = 2000;
  }

  /** Seed-time history item for one wallet (`owner`). */
  private log(a: { type: ActivityType; ts: number; sigLabel: string; owner: string; actor: string; actorLabel?: string; summary: string; amount?: string; gpu?: GpuId; series?: string }): void {
    const item: ActivityItem = { id: `act:${a.sigLabel}`, type: a.type, ts: a.ts, signature: sig(a.sigLabel), actor: a.actor, actorLabel: a.actorLabel ?? null, summary: a.summary };
    if (a.amount !== undefined) item.amount = a.amount;
    if (a.gpu) item.gpu = a.gpu;
    if (a.series) item.series = a.series;
    this.activityLog.push({ item, who: [a.owner] });
  }

  seriesLabel(se: Series): string {
    return `${gpuLabel(se.gpu)} ${monthLabel(se.month, true)}`;
  }

  private intentSentence(it: Intent): string {
    const se = this.series.get(it.series)!;
    return intentSummary(it, gpuHours(s(it.q)), this.seriesLabel(se), se.cap, usd);
  }

  // =========================================================================
  // SSE bus

  /** Emit one transaction's events. The signature depends only on the tx counter (see nextSig). */
  private emitTx(evs: Ev[]): string {
    this.txCounter += 1;
    this.slot += 1 + (this.txCounter % 3);
    const signature = sig(`tx:${this.txCounter}`);
    const ts = this.now();
    evs.forEach((e, n) => {
      const ev = { ...e, ts, slot: this.slot, signature } as SseEvent;
      const entry: StreamEntry = { id: `${this.slot}:${signature}:${n}`, ev };
      this.ring.push(entry);
      if (this.ring.length > SSE_RING) this.ring.shift();
      this.activityFromEvent(entry);
      for (const sub of this.subscribers) if (this.visible(ev, sub.wallet)) sub.send(entry);
    });
    return signature;
  }

  /** The signature the next emitTx will carry (fills record it on their trade row). */
  private nextSig(): string {
    return sig(`tx:${this.txCounter + 1}`);
  }

  /** Is this event delivered to a subscriber filtered by wallet? */
  visible(ev: SseEvent, wallet?: string): boolean {
    if (!wallet) return true;
    if (PUBLIC_EVENT_TYPES.includes(ev.type)) return true;
    const e = ev as unknown as Record<string, unknown>;
    return ["owner", "payee", "wallet", "agent"].some((k) => e[k] === wallet);
  }

  /** Entries after `since`, or null when `since` is not in the ring (client must resync). */
  replay(since: string): StreamEntry[] | null {
    const i = this.ring.findIndex((e) => e.id === since);
    if (i < 0) return null;
    return this.ring.slice(i + 1);
  }

  private activityFromEvent(entry: StreamEntry): void {
    const ev = entry.ev;
    const e = ev as unknown as Record<string, unknown>;
    const series = typeof e.series === "string" ? this.series.get(e.series) : undefined;
    const label = series ? this.seriesLabel(series) : "";
    let summary: string;
    let actor = (e.owner ?? e.payee ?? e.wallet ?? e.agent ?? null) as string | null;
    let actorLabel: string | null = null;
    let amount: string | undefined;
    switch (ev.type) {
      case "fix_posted":
        summary = `${this.gpus.get(ev.gpu)!.label} price for ${dayLabel(ev.day, false)}: ${usd(ev.value)} per GPU-hour`;
        actor = ev.writer === "cre" ? CRE_FORWARDER : KEEPER;
        actorLabel = ev.writer === "cre" ? "Chainlink CRE" : "embr standby keeper";
        amount = ev.value;
        break;
      case "fix_carried":
        summary = `${ev.gpu} price carried for ${dayLabel(ev.day, false)}: ${usd(ev.value)}`;
        actor = KEEPER;
        actorLabel = "embr keeper";
        break;
      case "series_listed":
        summary = `${label} listed: floor ${usd(ev.floor)}, cap ${usd(ev.cap)}`;
        actor = KEEPER;
        actorLabel = "embr keeper";
        break;
      case "series_settled":
        summary = `${label} month complete: Long pays ${usd(ev.longValue)}, Short pays ${usd(ev.shortValue)} per GPU-hour`;
        actor = null;
        break;
      case "bought":
        summary = `Bought ${gpuHours(ev.q)} ${ev.side === "long" ? "Long" : "Short"} of ${label} at ${usd(ev.price)}`;
        amount = ev.cost;
        break;
      case "sold":
        summary = `Sold ${gpuHours(ev.q)} ${ev.side === "long" ? "Long" : "Short"} of ${label} at ${usd(ev.price)}`;
        amount = ev.proceeds;
        break;
      case "position_opened":
        summary = `${ev.side === "long" ? "Locked a cost" : "Locked an income"}: ${gpuHours(ev.q)} of ${label}, paid daily`;
        amount = ev.paidNow;
        break;
      case "claimed":
        summary = `Paid ${usd(ev.amount)} on ${label}`;
        amount = ev.amount;
        break;
      case "unstreamed":
        summary = unstreamSummary(gpuHours(ev.q), label, ev.repaid, usd);
        amount = ev.repaid;
        break;
      case "pair_minted":
        summary = `Minted ${gpuHours(ev.q)} pairs of ${label}`;
        amount = ev.amount;
        break;
      case "pair_redeemed":
        summary = `Redeemed ${gpuHours(ev.q)} pairs of ${label}`;
        amount = ev.amount;
        break;
      case "order_placed": {
        const L = ev.side === "long" ? "Long" : "Short";
        const now = ev.way === "buy"
          ? { filled: gpuHours(ev.filledNow), filledAtoms: BigInt(ev.filledNow), qAtoms: BigInt(ev.q) }
          : { usdIn: BigInt(ev.usd) > 0n ? usd(ev.usd) : null };
        summary = orderPlacedSummary(ev.way, L, gpuHours(ev.q), usd(ev.price), label, now);
        amount = absMicro(ev.usd);
        break;
      }
      case "order_cancelled":
      case "fills_withdrawn": {
        const L = ev.side === "long" ? "Long" : "Short";
        summary = orderClosedSummary(ev.type, label, BigInt(ev.usd) > 0n ? usd(ev.usd) : null, BigInt(ev.base) > 0n ? `${gpuHours(ev.base)} ${L}` : null);
        amount = BigInt(ev.usd) > 0n ? ev.usd : undefined;
        break;
      }
      case "settled_tokens":
        summary = `Settled ${gpuHours(ev.q)} ${ev.side === "long" ? "Long" : "Short"} of ${label}`;
        amount = ev.amount;
        break;
      case "intent_created": {
        const it = this.intents.get(ev.intent);
        summary = it ? this.intentSentence(it) : "Set an \"If...\"";
        amount = it ? s(it.escrow) : undefined;
        break;
      }
      case "intent_executed": {
        const it = this.intents.get(ev.intent);
        summary = intentClosedSummary("executed", it ? isOwnPrice(it) : false, label, usd,
          { hours: gpuHours(ev.q), side: it?.side ?? "long", price: it ? ev.price : undefined, daily: it?.daily ?? false, cap: series?.cap });
        amount = ev.spent;
        break;
      }
      case "intent_cancelled":
      case "intent_expired": {
        const it = this.intents.get(ev.intent);
        summary = intentClosedSummary(ev.type === "intent_cancelled" ? "cancelled" : "expired", it ? isOwnPrice(it) : false, label, usd);
        break;
      }
      case "faucet_dripped":
        summary = `Got ${usd(ev.tusd)} test dollars and ${Number(BigInt(ev.sol) / 10_000_000n) / 100} SOL`;
        amount = ev.tusd;
        break;
      case "allowance_created":
        summary = `Gave an agent a ${usd(ev.budget)} pocket`;
        amount = ev.budget;
        actor = ev.owner;
        break;
      case "allowance_revoked":
        summary = `Disconnected an agent, ${usd(ev.refunded)} back`;
        amount = ev.refunded;
        actor = ev.owner;
        break;
      case "agent_trade":
        summary = `Agent bought ${gpuHours(ev.q)} ${ev.side === "long" ? "Long" : "Short"} of ${label} for ${usd(ev.cost)}`;
        amount = ev.cost;
        actor = ev.agent;
        actorLabel = this.allowances.get(ev.allowance)?.agentLabel ?? "Agent";
        break;
      case "agent_refused":
        summary = `Agent refused: ${ev.detail}`;
        actor = ev.agent;
        actorLabel = this.allowances.get(ev.allowance)?.agentLabel ?? "Agent";
        break;
      case "agent_approval_needed":
        summary = `Agent asks to buy ${gpuHours(ev.q)} of ${label}: tap to approve`;
        actor = ev.agent;
        actorLabel = this.allowances.get(ev.allowance)?.agentLabel ?? "Agent";
        break;
      case "approval_executed":
        summary = `Approved an agent trade for ${usd(ev.cost)}`;
        amount = ev.cost;
        actor = ev.owner;
        break;
      case "forecast_bet":
        summary = `Bet ${usd(ev.amountUsd)} on ${ev.side.toUpperCase()}`;
        amount = ev.amountUsd;
        break;
      case "forecast_settled":
        summary = `Forecast settled: ${ev.outcome.toUpperCase()}`;
        actor = null;
        break;
      default:
        return; // quote/book/fix_applied/markets_set/demo_rollover/resync are not activity
    }
    const item: ActivityItem = { id: `act:${entry.id}`, type: ev.type as ActivityType, ts: ev.ts, signature: ev.signature, actor, actorLabel, summary };
    if (amount !== undefined) item.amount = amount;
    if (series) {
      item.series = series.address;
      item.gpu = series.gpu;
    } else if ("gpu" in ev && typeof ev.gpu === "string") item.gpu = ev.gpu as GpuId;
    const who = PUBLIC_EVENT_TYPES.includes(ev.type) ? [] : (["owner", "payee", "wallet", "agent"].map((k) => e[k]).filter((x) => typeof x === "string") as string[]);
    this.activityLog.unshift({ item, who });
    if (this.activityLog.length > 2000) this.activityLog.length = 2000;
  }

  // =========================================================================
  // Views (route payloads)

  private nextRealFixTs(): number {
    const now = this.now();
    const today = Math.floor(now / 86400);
    const g = this.gpus.get("H100")!;
    // the fix for day d posts at day_start(d + 1) + 00:30
    return (g.nextDay + 1) * 86400 + 1800 > now ? (g.nextDay + 1) * 86400 + 1800 : (today + 1) * 86400 + 1800;
  }

  nextFixTs(gpu: GpuId): number {
    const g = this.gpus.get(gpu)!;
    if (!g.demo) return this.nextRealFixTs();
    return this.demoLastTickTs + (this.opts.frozenNow !== undefined ? DEMO_DAY_SECS : this.tickSecs);
  }

  config(): ConfigResponse {
    const tokens: ConfigResponse["tokens"] = [
      { mint: USD_MINT, name: "embr test dollar", symbol: "tUSD", side: "usd", series: null, gpu: null, demo: false },
    ];
    for (const se of this.series.values()) {
      for (const side of ["long", "short"] as Side[]) {
        tokens.push({
          mint: side === "long" ? se.longMint : se.shortMint,
          name: tokenName(se.gpu, se.month, side),
          symbol: tokenSymbol(se.gpu, se.month, side),
          side,
          series: se.address,
          gpu: se.gpu,
          demo: se.demo,
        });
      }
    }
    const gpus: ConfigResponse["gpus"] = (["H100", "H200", "B200", "dH100"] as GpuId[]).map((id) => {
      const g = this.gpus.get(id)!;
      return { id, realId: g.realId, label: g.label, demo: g.demo, daySecs: g.daySecs, nextFixTs: this.nextFixTs(id) };
    });
    return {
      clientVersion: CLIENT_VERSION,
      contractVersion: CONTRACT_VERSION,
      cluster: "devnet",
      programId: PROGRAM_ID,
      phoenixProgramId: PHOENIX_PROGRAM_ID,
      usdMint: USD_MINT,
      rpcHttp: "https://api.devnet.solana.com",
      rpcWs: "wss://api.devnet.solana.com",
      rpcFallbackHttp: "https://api.devnet.solana.com",
      rpcFallbackWs: "wss://api.devnet.solana.com",
      privyAppId: "cmxacvilz01j60hjmqavbv4cx",
      turnstileSiteKey: null,
      evidenceBase: EVIDENCE_BASE,
      mcpUrl: MCP_URL,
      faucet: { tusd: s(FAUCET_TUSD), sol: s(FAUCET_SOL), cooldownSecs: FAUCET_COOLDOWN },
      tokens,
      explorer: { tx: EXPLORER_TX, address: EXPLORER_ADDRESS, market: EXPLORER_MARKET },
      gpus,
      defaultGpu: "H100",
      demoId: "dH100",
      cre: CRE_COPY,
      nextFixTs: this.nextRealFixTs(),
      now: this.now(),
      mock: true,
    };
  }

  faucet(req: FaucetRequest): { status: number; body: FaucetResponse | ApiErrorBody } {
    if (!req || typeof req.wallet !== "string" || req.wallet.length < 32) return { status: 400, body: { error: "BadRequest", message: "wallet must be a base58 address" } };
    const now = this.now();
    const w = this.wallet(req.wallet);
    if (now < w.nextDripTs) return { status: 429, body: { error: "FaucetCooldown", retryAt: w.nextDripTs } };
    w.tusd += FAUCET_TUSD;
    w.sol += FAUCET_SOL;
    w.nextDripTs = now + FAUCET_COOLDOWN;
    const signature = this.emitTx([{ type: "faucet_dripped", wallet: req.wallet, tusd: s(FAUCET_TUSD), sol: s(FAUCET_SOL) }]);
    return { status: 200, body: { signature, tusd: s(FAUCET_TUSD), sol: s(FAUCET_SOL), nextDripTs: w.nextDripTs } };
  }

  holdings(owner: string): HoldingsResponse {
    const w = this.wallet(owner);
    const series: HoldingsResponse["series"] = [];
    for (const [addrS, b] of w.bal) {
      if (b.long === 0n && b.short === 0n) continue;
      const se = this.series.get(addrS)!;
      // no bid: value the side at its settle value once final, else at fair
      const f = se.k >= se.n ? { long: settleValue(this.math(se), "long", U), short: settleValue(this.math(se), "short", U) } : this.fairs(se);
      const bidL = se.books.long.bids[0]?.price ?? f.long;
      const bidS = se.books.short.bids[0]?.price ?? f.short;
      series.push({ series: addrS, gpu: se.gpu, month: se.month, longBalance: s(b.long), shortBalance: s(b.short), longValue: s((b.long * bidL) / U), shortValue: s((b.short * bidS) / U) });
    }
    const forecasts: HoldingsResponse["forecasts"] = [];
    for (const [id, h] of w.forecasts) {
      if (h.yes > 0n) forecasts.push({ id, side: "yes", shares: s(h.yes) });
      if (h.no > 0n) forecasts.push({ id, side: "no", shares: s(h.no) });
    }
    return { owner, tusd: s(w.tusd), solLamports: s(w.sol), series, forecasts };
  }

  gpu(id: string): Gpu | undefined {
    return this.gpus.get(id as GpuId);
  }

  indexToday(id: GpuId): IndexToday {
    const g = this.gpus.get(id)!;
    const f = g.fixes.get(g.nextDay - 1)!;
    const prev = g.fixes.get(g.nextDay - 2) ?? null;
    const now = this.now();
    const into = g.demo ? 0 : now - (g.nextDay * 86400);
    return {
      gpu: id,
      day: f.day,
      date: isoDate(f.day),
      value: s(f.value),
      prevValue: prev ? s(prev.value) : (g.seeded.length ? s(g.seeded[g.seeded.length - 1]!.value) : null),
      status: f.status,
      n: f.n,
      fresh: f.fresh,
      late: f.late,
      writer: f.writer,
      postedTs: f.postedTs,
      signature: f.signature,
      evidenceUrl: g.demo ? `${EVIDENCE_BASE}/demo/${this.demoSeries}/${f.day}.json` : `${EVIDENCE_BASE}/${isoDate(f.day)}/${id}.json`,
      evidenceHash: f.evidenceHash,
      methodHash: g.methodHash,
      clouds: f.clouds.map((c) => ({ cloud: c.cloud, label: c.label, price: c.price === null ? null : s(c.price), state: c.state, reads: 12, url: c.url })),
      live: g.demo ? { provisional: null, readsSoFar: 0 } : { provisional: s(f.value + (Math.floor(into / 3600) % 2 === 0 ? 0n : TICK)), readsSoFar: Math.max(0, Math.min(12, Math.floor(into / 7200))) },
      nextFixTs: this.nextFixTs(id),
    };
  }

  indexHistory(id: GpuId, from?: number, to?: number): IndexHistory {
    const g = this.gpus.get(id)!;
    const pts: IndexHistory["points"] = g.seeded.map((p) => ({ day: p.day, date: isoDate(p.day), value: s(p.value), status: "full" as FixStatus, seeded: true }));
    for (const f of [...g.fixes.values()].sort((a, b) => a.day - b.day)) {
      const clouds: Record<string, string | null> = {};
      for (const c of f.clouds) clouds[c.cloud] = c.price === null ? null : s(c.price);
      pts.push({ day: f.day, date: isoDate(f.day), value: s(f.value), status: f.status, seeded: false, writer: f.writer, signature: f.signature, clouds });
    }
    const points = pts.filter((p) => (from === undefined || p.day >= from) && (to === undefined || p.day <= to));
    const gaps = g.gaps.filter((x) => (from === undefined || x.to >= from) && (to === undefined || x.from <= to));
    return { gpu: id, points, gaps };
  }

  explain(id: GpuId): ExplainResponse {
    const g = this.gpus.get(id)!;
    const f = g.fixes.get(g.nextDay - 1)!;
    return {
      gpu: id,
      day: f.day,
      date: isoDate(f.day),
      today: s(f.value),
      clouds: f.clouds.map((c) => ({ cloud: c.cloud, label: c.label, price: c.price === null ? null : s(c.price), url: c.url, fetchedAt: f.postedTs - 1800 - 600, state: c.state, inMedian: c.inMedian })),
      median: s(f.value),
      n: f.n,
      note: `Middle of ${f.n} cloud prices, rounded to the cent.${f.clouds.some((c) => !c.inMedian) ? " Verda is shown beside the index because its price moves during the day." : ""} Mock data: cloud prices are illustrative.`,
    };
  }

  method(id: GpuId): MethodResponse {
    const g = this.gpus.get(id)!;
    return {
      gpu: id,
      methodHash: g.methodHash,
      clouds: CLOUDS.filter((c) => c.price[g.realId] !== undefined).map((c) => ({ cloud: c.cloud, label: c.label, url: c.url })),
      rules: { minReads: 12, holdDays: 5, full: 5, degraded: 3, postUtc: "00:30", graceSecs: g.demo ? 120 : GRACE_SECS },
      text: METHOD_TEXT,
    };
  }

  private quoteOf(se: Series) {
    const L = se.books.long;
    const S = se.books.short;
    const f = this.fairs(se);
    const fb = (lv: Level[] | undefined, fallback: bigint) => s(lv && lv[0] ? lv[0].price : fallback);
    const validUntil = se.quotePostedTs + (se.demo ? 120 : 600);
    return {
      bid: fb(L.bids, f.long),
      ask: fb(L.asks, f.long),
      longPrice: fb(L.asks, f.long),
      shortPrice: fb(S.asks, f.short),
      shortBid: fb(S.bids, f.short),
      shortAsk: fb(S.asks, f.short),
      validUntil,
      fresh: this.now() <= validUntil && se.k < se.n,
    };
  }

  seriesItem(se: Series): SeriesItem {
    const m = this.math(se);
    const c = cone(m);
    return {
      address: se.address,
      gpu: se.gpu,
      realGpu: se.realGpu,
      demo: se.demo,
      month: se.month,
      monthLabel: monthLabel(se.month),
      label: `${se.gpu} ${monthLabel(se.month)}`,
      startDay: se.startDay,
      startTs: se.startTs,
      daySecs: se.daySecs,
      n: se.n,
      k: se.k,
      floor: s(se.floor),
      cap: s(se.cap),
      x0: s(se.x0),
      bandGrade: se.bandGrade,
      s: s(se.s),
      lastX: se.lastX === null ? null : s(se.lastX),
      longMint: se.longMint,
      shortMint: se.shortMint,
      vault: se.vault,
      markets: { long: se.markets.long, short: se.markets.short },
      status: this.statusOf(se),
      fair: s(this.fairs(se).long),
      cone: { low: s(c.low), high: s(c.high) },
      quote: this.quoteOf(se),
      nextFixTs: this.nextFixTs(se.gpu),
    };
  }

  seriesList(gpu?: string): SeriesItem[] {
    const order = (x: Series) => ["H100", "H200", "B200", "dH100"].indexOf(x.gpu) * 1e6 + x.month;
    return [...this.series.values()].filter((x) => !gpu || x.gpu === gpu).sort((a, b) => order(a) - order(b)).map((x) => this.seriesItem(x));
  }

  getSeries(address: string): Series | undefined {
    return this.series.get(address);
  }

  seriesDetail(address: string): SeriesDetail | undefined {
    const se = this.series.get(address);
    if (!se) return undefined;
    return {
      ...this.seriesItem(se),
      fixes: se.fixes.map((f) => ({ k: f.k, day: f.day, date: isoDate(f.day), x: s(f.x), c: s(f.c), forced: f.forced, status: f.status, writer: f.writer })),
    };
  }

  quotes(address: string): QuotesResponse | undefined {
    const se = this.series.get(address);
    if (!se) return undefined;
    const q = this.quoteOf(se);
    const c = cone(this.math(se));
    return {
      series: address, bid: q.bid, ask: q.ask, longPrice: q.longPrice, shortPrice: q.shortPrice, shortBid: q.shortBid, shortAsk: q.shortAsk,
      validUntil: q.validUntil, postedTs: se.quotePostedTs, fair: s(this.fairs(se).long), cone: { low: s(c.low), high: s(c.high) },
    };
  }

  book(address: string, side: Side): BookResponse | undefined {
    const se = this.series.get(address);
    if (!se) return undefined;
    const b = se.books[side];
    const lv = (l: Level): BookLevel => ({ price: s(l.price), size: s(l.size) });
    return {
      series: address,
      side,
      market: se.markets[side],
      bids: b.bids.slice(0, 10).map(lv),
      asks: b.asks.slice(0, 10).map(lv),
      last: b.last === null ? null : s(b.last),
      spread: b.bids[0] && b.asks[0] ? s(b.asks[0].price - b.bids[0].price) : null,
      updatedTs: b.updatedTs,
      // the mock's books stand for open (Seat Manager) markets: limit orders are allowed everywhere
      openBook: true,
    };
  }

  /** Resting limit orders (the mock never fills them; cancel returns the escrow). */
  limitOrders = new Map<string, { id: string; owner: string; series: string; side: Side; way: "buy" | "sell"; price: bigint; q: bigint; escrow: bigint }>();
  private limitSeq = 1n;

  /** "owner|series|side" of every market where the wallet claimed a seat (its first limit order). */
  seats = new Set<string>();

  ordersOf(owner: string): OrdersResponse {
    const orders: OpenOrderItem[] = [];
    for (const o of this.limitOrders.values()) {
      if (o.owner !== owner) continue;
      const se = this.series.get(o.series);
      if (!se) continue;
      orders.push({ id: o.id, series: o.series, gpu: se.gpu, month: se.month, side: o.side, way: o.way, price: s(o.price), q: s(o.q) });
    }
    const seats = [...this.seats].filter((k) => k.startsWith(`${owner}|`)).map((k) => {
      const [, series, side] = k.split("|");
      return { series: series!, side: side as Side };
    });
    return { orders, unsettled: [], seats };
  }

  trades(address: string, side: Side | undefined, limit: number): TradeItem[] | undefined {
    const se = this.series.get(address);
    if (!se) return undefined;
    const list = side ? se.trades[side] : [...se.trades.long, ...se.trades.short].sort((a, b) => b.ts - a.ts);
    return list.slice(0, Math.max(1, Math.min(200, limit)));
  }

  private positionItem(p: Position): PositionItem {
    const se = this.series.get(p.series)!;
    const ow = p.closed ? p.paid : owed(this.math(se), p.side, p.q);
    return {
      address: p.address,
      series: p.series,
      gpu: se.gpu,
      owner: p.owner,
      id: s(p.id),
      nonce: s(p.nonce),
      side: p.side,
      q: s(p.q),
      paid: s(p.paid),
      owed: s(ow),
      claimable: s(maxB(0n, ow - p.paid)),
      daily: p.daily,
      closed: p.closed,
      payee: p.payee,
      rentPayer: p.rentPayer,
      openedK: p.openedK,
      nextPayTs: p.closed || se.k >= se.n ? null : this.nextFixTs(se.gpu) + (se.demo ? 5 : 600),
    };
  }

  positionsOf(owner: string): PositionItem[] {
    this.wallet(owner);
    return [...this.positions.values()].filter((p) => p.owner === owner).sort((a, b) => Number(a.closed) - Number(b.closed) || Number(b.id - a.id) || a.address.localeCompare(b.address)).map((p) => this.positionItem(p));
  }

  private intentItem(it: Intent): IntentItem {
    const se = this.series.get(it.series)!;
    const out: IntentItem = {
      address: it.address, owner: it.owner, series: it.series, gpu: se.gpu, nonce: s(it.nonce), positionNonce: s(it.positionNonce), side: it.side, q: s(it.q),
      triggerKind: it.triggerKind, triggerValue: s(it.triggerValue), maxPrice: s(it.maxPrice), daily: it.daily, expiry: it.expiry, createdDay: it.createdDay,
      escrow: s(it.escrow), state: it.state,
    };
    if (it.executedSignature) out.executedSignature = it.executedSignature;
    return out;
  }

  intentsOf(owner: string): IntentItem[] {
    this.wallet(owner);
    const rank = { open: 0, executed: 1, cancelled: 2, expired: 3 };
    return [...this.intents.values()].filter((i) => i.owner === owner).sort((a, b) => rank[a.state] - rank[b.state] || Number(b.nonce - a.nonce)).map((i) => this.intentItem(i));
  }

  /** Without wallet: the public feed (everything). With wallet: only that wallet's items. */
  activity(wallet: string | undefined, limit: number): ActivityItem[] {
    if (wallet) this.wallet(wallet);
    const lim = Math.max(1, Math.min(200, limit));
    const list = wallet ? this.activityLog.filter((a) => a.who.includes(wallet)) : this.activityLog;
    return list.slice(0, lim).map((a) => a.item);
  }

  stats(): StatsResponse {
    let paid = 0n;
    for (const p of this.positions.values()) paid += p.paid;
    let fixes = 0;
    for (const g of this.gpus.values()) fixes += g.fixes.size;
    const ours = new Set([FIXTURE_OWNER]);
    return {
      wallets: [...this.wallets.keys()].filter((w) => !ours.has(w)).length + 41,
      positions: [...this.positions.values()].filter((p) => !p.closed).length + 57,
      paidOutTotal: s(paid + 18_342n * U),
      fixesPosted: fixes,
      intentsExecuted: [...this.intents.values()].filter((i) => i.state === "executed").length + 9,
      agentTrades: this.activityLog.filter((a) => a.item.type === "agent_trade").length + 6,
      excludesOurAddresses: true,
      asOf: this.now(),
    };
  }

  whoRunsOnWhat(): WhoRunsOnWhat {
    return { asOf: "2026-12-01", labs: LABS };
  }

  news(gpu?: string): NewsItem[] {
    return gpu ? NEWS.filter((n) => n.gpus.includes(gpu as RealGpuId)) : NEWS;
  }

  computeChain(): ComputeChainResponse {
    const now = this.now();
    const dow = new Date(now * 1000).getUTCDay();
    const weekend = dow === 0 || dow === 6;
    const out: ComputeChainResponse = { asOf: now - 60, marketOpen: !weekend, markets: COMPUTE_CHAIN, twoWays: TWO_WAYS, credit: "Prices from Phoenix." };
    if (weekend) out.weekendNote = "Stock markets are closed. Weekend prices are set by trading on Phoenix.";
    return out;
  }

  private forecastItem(f: Forecast): ForecastItem {
    return {
      id: f.id, gpu: f.gpu, question: f.question, strike: s(f.strike), compare: f.compare, resolveDay: f.resolveDay, closeTs: f.closeTs,
      yesPrice: s(f.yes), noPrice: s(U - f.yes), liquidityUsd: s(f.liquidity), state: f.state, outcome: f.outcome, settleSignature: f.settleSignature,
    };
  }

  forecastsList(gpu?: string): ForecastItem[] {
    return [...this.forecasts.values()].filter((f) => !gpu || f.gpu === gpu).map((f) => this.forecastItem(f));
  }

  agentPair(owner: string): AgentPairResponse {
    this.pairings += 1;
    const pairingId = `pair_${addr(`pairing:${owner}:${this.pairings}`).slice(0, 16)}`;
    // a fresh agent for every pairing, like live (FIXTURE_AGENT is the seeded, already-funded one)
    return { agentPubkey: addr(`agent:${owner}:${this.pairings}`), pairingId, mcpUrl: `${MCP_URL}?pairing=${pairingId}` };
  }

  private allowanceState(a: Allowance): AllowanceState {
    if (a.revoked) return "revoked";
    if (this.now() >= a.endTs) return "expired";
    if (a.escrow === 0n) return "exhausted";
    return "active";
  }

  private allowanceItem(a: Allowance): AllowanceItem {
    this.rollAgentDay(a);
    return {
      address: a.address, owner: a.owner, agent: a.agent, agentLabel: a.agentLabel, budget: s(a.budget), spent: s(a.spent), escrow: s(a.escrow),
      capPerTrade: s(a.capPerTrade), tradesPerDay: a.tradesPerDay, tradesToday: a.tradesToday, dayStartTs: a.dayStartTs, endTs: a.endTs,
      revoked: a.revoked, createdTs: a.createdTs, state: this.allowanceState(a),
      pendingApprovals: [...this.approvals.values()].filter((p) => p.allowance === a.address && this.approvalState(p) === "pending").map((p) => p.id),
    };
  }

  allowancesOf(owner: string): AllowanceItem[] {
    this.wallet(owner);
    return [...this.allowances.values()].filter((a) => a.owner === owner).map((a) => this.allowanceItem(a));
  }

  private approvalState(p: Approval): ApprovalState {
    if (p.state === "pending" && this.now() > p.expiresTs) return "expired";
    return p.state;
  }

  approval(id: string): ApprovalItem | undefined {
    const p = this.approvals.get(id);
    if (!p) return undefined;
    const se = this.series.get(p.series)!;
    return {
      id: p.id, owner: p.owner, agent: p.agent, series: p.series, gpu: se.gpu, side: p.side, q: s(p.q), maxPrice: s(p.maxPrice), daily: p.daily,
      reason: p.reason, expiresTs: p.expiresTs, state: this.approvalState(p), preview: this.tradePreview(se, p.side, "buy", p.q, p.daily),
    };
  }

  status(): StatusResponse {
    const lastFix: StatusResponse["lastFix"] = {};
    for (const g of this.gpus.values()) {
      const f = g.fixes.get(g.nextDay - 1);
      if (f) lastFix[g.id] = { day: f.day, writer: f.writer, postedTs: f.postedTs };
    }
    return { ok: true, lastFix, sseClients: this.subscribers.size, rpcCreditsUsed: null, now: this.now() };
  }

  // =========================================================================
  // Previews

  private walk(levels: Level[], q: bigint, limit?: bigint, isBuy = true) {
    let left = q;
    let num = 0n;
    let filled = 0n;
    let best: bigint | null = null;
    let worst: bigint | null = null;
    let total = 0n;
    for (const l of levels) {
      total += l.size;
      if (left === 0n) continue;
      if (limit !== undefined && (isBuy ? l.price > limit : l.price < limit)) continue;
      const take = minB(left, l.size);
      num += take * l.price;
      filled += take;
      left -= take;
      if (best === null) best = l.price;
      worst = l.price;
    }
    return { num, filled, best, worst, total };
  }

  tradePreview(se: Series, side: Side, action: "buy" | "sell", q: bigint, daily: boolean): TradePreview {
    const zero = "0";
    const base: TradePreview = {
      ok: false, venue: "phoenix", avgPrice: zero, worstPrice: zero, bestPrice: zero, slippageBps: 0, feeUsd: zero, maxFillable: zero,
      cost: zero, maxLoss: zero, bestCase: zero, worstCase: zero, dailyPayEstimate: zero, paidNow: zero,
      rentLamports: s(action === "buy" ? ATA_RENT + (daily ? POSITION_RENT : 0n) : 0n), networkFeeLamports: s(NETWORK_FEE),
    };
    if (q <= 0n) return { ...base, error: "ZeroAmount" };
    if (q % TRADE_LOT !== 0n) return { ...base, error: "NotTradeLot" };
    if (se.k >= se.n) return { ...base, error: "MonthFinal" };
    const book = se.books[side];
    const w = this.walk(action === "buy" ? book.asks : book.bids, q);
    const m = this.math(se);
    // money fields describe what can fill: when the book is too thin (ok:false) they are for
    // maxFillable, never for the full requested q (UI nit, Dec 5). Payout and daily-pay math is
    // the client's (packages/client/src/previews.ts), so mock, live and UI agree.
    const qq = w.filled;
    const { worst: worstPay, best: bestPay } = payoutBounds(m, side, qq);
    const cost = action === "buy" ? ceilDiv(w.num, U) : w.num / U;
    const daily1 = dailyPay(m, side, qq, this.xOf(se));
    const out: TradePreview = {
      ...base,
      ok: w.filled === q,
      avgPrice: s(w.filled > 0n ? w.num / w.filled : 0n),
      worstPrice: s(w.worst ?? 0n),
      bestPrice: s(w.best ?? 0n),
      slippageBps: w.best && w.worst ? Number(((w.worst > w.best ? w.worst - w.best : w.best - w.worst) * 10_000n) / w.best) : 0,
      maxFillable: s(w.total),
      cost: s(cost),
      maxLoss: s(action === "buy" ? maxB(0n, cost - worstPay) : maxB(0n, bestPay - cost)),
      bestCase: s(action === "buy" ? bestPay - cost : cost - worstPay),
      worstCase: s(action === "buy" ? worstPay - cost : cost - bestPay),
      dailyPayEstimate: s(action === "buy" && daily ? daily1 : 0n),
      paidNow: s(action === "buy" && daily ? owed(m, side, qq) : 0n),
    };
    if (!out.ok) out.error = "NotEnoughLiquidity";
    return out;
  }

  private exitPreview(p: Position): ExitPreview {
    const se = this.series.get(p.series)!;
    const base: ExitPreview = { ok: false, venue: "phoenix", proceeds: "0", repay: s(p.paid), net: "0", rentLamports: s(-POSITION_RENT), networkFeeLamports: s(NETWORK_FEE) };
    if (p.closed) return { ...base, error: "PositionClosed" };
    if (se.k >= se.n) return { ...base, error: "MonthFinal" };
    const w = this.walk(se.books[p.side].bids, p.q);
    const proceeds = w.num / U;
    const wal = this.wallet(p.owner);
    const out: ExitPreview = { ...base, ok: w.filled === p.q && wal.tusd >= p.paid, proceeds: s(proceeds), net: s(proceeds - p.paid) };
    if (wal.tusd < p.paid) {
      out.needsUsd = s(p.paid - wal.tusd);
      out.error = "InsufficientFunds";
    } else if (w.filled < p.q) out.error = "NotEnoughLiquidity";
    return out;
  }

  private intentPreview(se: Series, side: Side, q: bigint, maxPrice: bigint, expiry: number): IntentPreview {
    const escrow = ceilDiv(maxPrice * q, U);
    const w = this.walk(se.books[side].asks, q, maxPrice);
    const spent = w.filled === q ? ceilDiv(w.num, U) : escrow;
    const out: IntentPreview = {
      ok: q > 0n && q % TRADE_LOT === 0n && expiry > this.now(),
      escrowUsd: s(escrow), refundOnExecute: s(escrow - spent), refundOnExpiry: s(escrow), expiryTs: expiry,
      rentLamports: s(INTENT_RENT + ATA_RENT), networkFeeLamports: s(NETWORK_FEE),
    };
    if (q <= 0n) out.error = "ZeroAmount";
    else if (q % TRADE_LOT !== 0n) out.error = "NotTradeLot";
    else if (expiry <= this.now()) out.error = "IntentExpired";
    return out;
  }

  private forecastPreview(f: Forecast, side: ForecastSide, amount: bigint): ForecastPreview {
    const p = side === "yes" ? f.yes : U - f.yes;
    const impact = minB((amount * U) / (2n * f.liquidity), U - p - 10_000n);
    const avg = p + impact / 2n;
    const shares = avg > 0n ? (amount * U) / avg : 0n;
    const out: ForecastPreview = {
      ok: f.state === "open" && amount > 0n,
      side, amountUsd: s(amount), shares: s(shares), avgPrice: s(avg), maxPayout: s(shares), priceImpactBps: p > 0n ? Number((impact * 10_000n) / p) : 0,
      rentLamports: s(ATA_RENT), networkFeeLamports: s(NETWORK_FEE),
    };
    if (f.state !== "open") out.error = "ForecastClosed";
    else if (amount <= 0n) out.error = "ZeroAmount";
    return out;
  }

  preview(req: PreviewRequest): PreviewResponse | { error: ErrorCode; message: string } {
    try {
      switch (req.kind) {
        case "trade": {
          const se = this.mustSeries(req.series);
          return this.tradePreview(se, req.side, req.action, BigInt(req.q), req.daily ?? false);
        }
        case "exit": {
          const p = this.positions.get(req.position) ?? fail("NotFound", "unknown position");
          return this.exitPreview(p);
        }
        case "intent": {
          const se = this.mustSeries(req.series);
          return this.intentPreview(se, req.side, BigInt(req.q), BigInt(req.maxPrice), req.expiry);
        }
        case "forecast": {
          const f = this.forecasts.get(req.id) ?? fail("NotFound", "unknown forecast");
          return this.forecastPreview(f, req.side, BigInt(req.amountUsd));
        }
        default:
          return { error: "BadRequest", message: "kind must be trade | exit | intent | forecast" };
      }
    } catch (e) {
      if (e instanceof ActionError) return { error: e.code, message: e.message };
      return { error: "BadRequest", message: String((e as Error).message ?? e) };
    }
  }

  private mustSeries(address: string): Series {
    return this.series.get(address) ?? fail("NotFound", `unknown series ${address}`);
  }

  // =========================================================================
  // Mock actions

  action(a: MockAction): MockActionResponse {
    const startSlot = this.slot;
    try {
      const { signature, created } = this.runAction(a);
      const events = this.ring.filter((e) => e.ev.slot > startSlot).map((e) => e.ev.type);
      const out: MockActionResponse = { ok: true, signature, events };
      if (created) out.created = created;
      return out;
    } catch (e) {
      if (e instanceof ActionError) return { ok: false, error: e.code, message: e.message };
      return { ok: false, error: "BadRequest", message: String((e as Error)?.message ?? e) };
    }
  }

  private q(v: unknown): bigint {
    if (typeof v !== "string" && typeof v !== "number") fail("BadRequest", "q must be a decimal string");
    const q = BigInt(v as string);
    if (q <= 0n) fail("ZeroAmount");
    if (q > 1_000_000_000_000n) fail("AmountTooLarge");
    return q;
  }

  /** Phoenix IOC fill for `owner`, all or nothing. Returns cost (buy, rounded up) or proceeds (sell). */
  private fill(se: Series, side: Side, action: "buy" | "sell", q: bigint, limit?: bigint): { amount: bigint; avg: bigint } {
    if (q % TRADE_LOT !== 0n) fail("NotTradeLot");
    if (se.k >= se.n) fail("MonthFinal");
    const book = se.books[side];
    const levels = action === "buy" ? book.asks : book.bids;
    const w = this.walk(levels, q, limit, action === "buy");
    if (w.filled < q) {
      const all = this.walk(levels, q);
      if (all.filled < q) fail("NotEnoughLiquidity", "the book cannot fill the full size");
      fail(action === "buy" ? "PriceAboveMax" : "SlippageTooHigh", "the full size does not fill inside your price");
    }
    // consume
    let left = q;
    for (const l of levels) {
      if (left === 0n) break;
      if (limit !== undefined && (action === "buy" ? l.price > limit : l.price < limit)) continue;
      const take = minB(left, l.size);
      l.size -= take;
      left -= take;
    }
    const kept = levels.filter((l) => l.size > 0n);
    if (action === "buy") book.asks = kept;
    else book.bids = kept;
    const avg = w.num / q;
    book.last = w.worst;
    book.updatedTs = this.now();
    se.trades[side].unshift({ ts: this.now(), price: s(avg), size: s(q), takerSide: action, signature: this.nextSig() });
    if (se.trades[side].length > 200) se.trades[side].length = 200;
    return { amount: action === "buy" ? ceilDiv(w.num, U) : w.num / U, avg };
  }

  private bookEvents(se: Series, side: Side): Ev[] {
    const b = se.books[side];
    return [{ type: "book_updated", series: se.address, side, bestBid: b.bids[0] ? s(b.bids[0].price) : null, bestAsk: b.asks[0] ? s(b.asks[0].price) : null }];
  }

  private openPosition(se: Series, owner: string, payee: string, rentPayer: string, side: Side, q: bigint, daily: boolean): { p: Position; paidNow: bigint } {
    if (se.k >= se.n) fail("MonthFinal");
    const id = se.nextPositionId++;
    const nonce = BigInt(2_000_000 + this.txCounter * 10 + Number(id % 10n));
    const p: Position = {
      address: addr(`pos:${se.address}:${owner}:${nonce}:${this.txCounter}`), series: se.address, owner, payee, rentPayer, id, nonce, side, daily,
      closed: false, openedK: se.k, q, paid: 0n,
    };
    const paidNow = owed(this.math(se), side, q);
    p.paid = paidNow;
    this.wallet(payee).tusd += paidNow;
    this.positions.set(p.address, p);
    return { p, paidNow };
  }

  private runAction(a: MockAction): { signature: string; created?: string } {
    if (!a || typeof a !== "object" || typeof (a as { type?: unknown }).type !== "string") fail("BadRequest", "body must be {type, ...}");
    const now = this.now();
    switch (a.type) {
      case "lockCost":
      case "lockIncome":
      case "buyLong":
      case "buyShort": {
        const se = this.mustSeries(a.series);
        const side: Side = a.type === "lockCost" ? "long" : a.type === "lockIncome" ? "short" : sideOf(a.type);
        const daily = a.type === "lockCost" || a.type === "lockIncome" ? true : ("daily" in a ? a.daily ?? false : false);
        const q = this.q(a.q);
        const w = this.wallet(a.owner);
        const pre = this.tradePreview(se, side, "buy", q, daily);
        if (pre.error && pre.error !== "NotEnoughLiquidity") fail(pre.error);
        if (w.tusd < BigInt(pre.cost)) fail("InsufficientFunds", `needs ${usd(pre.cost)}`);
        const { amount, avg } = this.fill(se, side, "buy", q, a.maxPrice ? BigInt(a.maxPrice) : undefined);
        w.tusd -= amount;
        const evs: Ev[] = [];
        let created: string | undefined;
        if (daily) {
          const payee = a.payee ?? a.owner;
          const { p, paidNow } = this.openPosition(se, a.owner, payee, a.owner, side, q, true);
          created = p.address;
          evs.push({ type: "bought", series: se.address, side, owner: a.owner, q: s(q), price: s(avg), cost: s(amount), daily: true, venue: "phoenix", position: p.address });
          evs.push({ type: "position_opened", series: se.address, position: p.address, owner: a.owner, side, q: s(q), paidNow: s(paidNow), daily: true });
        } else {
          this.bal(w, se.address)[side] += q;
          evs.push({ type: "bought", series: se.address, side, owner: a.owner, q: s(q), price: s(avg), cost: s(amount), daily: false, venue: "phoenix" });
        }
        evs.push(...this.bookEvents(se, side));
        const signature = this.emitTx(evs);
        return created ? { signature, created } : { signature };
      }
      case "placeLimit": {
        const se = this.mustSeries(a.series);
        const q = this.q(a.q);
        if (q % TRADE_LOT !== 0n) fail("NotTradeLot");
        const price = BigInt(a.price);
        if (price <= 0n || price % 10_000n !== 0n) fail("BadParams", "price must be a positive multiple of $0.01");
        const b = se.books[a.side];
        if (a.postOnly !== false && (a.way === "buy" ? b.asks[0] && price >= b.asks[0].price : b.bids[0] && price <= b.bids[0].price))
          fail("BadParams", "a post-only order would cross the book");
        const w = this.wallet(a.owner);
        const crosses = a.way === "buy" ? b.asks[0] && price >= b.asks[0].price : b.bids[0] && price <= b.bids[0].price;
        // Like Phoenix (measured live Dec 7, ops/partial-limit-e2e.ts): a postOnly:false order that
        // crosses takes what trades at or inside its price at once, straight to the wallet, and the
        // remainder rests as an order with its escrow. Takes are whole trade lots.
        const inside = crosses ? this.walk(a.way === "buy" ? b.asks : b.bids, q, price, a.way === "buy").filled : 0n;
        const takeQ = inside - (inside % TRADE_LOT);
        const rest = q - takeQ;
        const restEscrow = a.way === "buy" ? ceilDiv(price * rest, U) : rest;
        // one History row per order, like the live relay (order_placed: what traded at once, what rests)
        let takeUsd = 0n;
        const placed = (usdMoved: bigint): Ev => ({ type: "order_placed", series: se.address, side: a.side, owner: a.owner, way: a.way, price: s(price), q: s(q), filledNow: s(a.way === "buy" ? takeQ : 0n), usd: s(usdMoved) });
        if (takeQ > 0n) {
          const pre = this.tradePreview(se, a.side, a.way, takeQ, false);
          const bal = this.bal(w, se.address);
          if (a.way === "buy" && w.tusd < BigInt(pre.cost) + restEscrow) fail("InsufficientFunds", `needs ${usd(s(BigInt(pre.cost) + restEscrow))}`);
          if (a.way === "sell" && bal[a.side] < q) fail("InsufficientFunds", "not enough tokens");
          const { amount } = this.fill(se, a.side, a.way, takeQ, price);
          if (a.way === "buy") {
            w.tusd -= amount;
            bal[a.side] += takeQ;
          } else {
            bal[a.side] -= takeQ;
            w.tusd += amount;
          }
          takeUsd = a.way === "buy" ? -amount : amount;
          if (rest === 0n) {
            this.seats.add(`${a.owner}|${se.address}|${a.side}`); // the first order claims the seat
            return { signature: this.emitTx([placed(takeUsd), ...this.bookEvents(se, a.side)]) };
          }
        }
        if (a.way === "buy") {
          if (w.tusd < restEscrow) fail("InsufficientFunds", `needs ${usd(s(restEscrow))}`);
          w.tusd -= restEscrow;
        } else {
          const bal = this.bal(w, se.address);
          if (bal[a.side] < rest) fail("InsufficientFunds", "not enough tokens");
          bal[a.side] -= rest;
        }
        const seq = this.limitSeq++;
        const ticks = price / 10_000n;
        const id = a.way === "buy" ? `b-${ticks}-${(1n << 64n) - 1n - seq}` : `a-${ticks}-${seq}`;
        this.limitOrders.set(id, { id, owner: a.owner, series: se.address, side: a.side, way: a.way, price, q: rest, escrow: restEscrow });
        this.seats.add(`${a.owner}|${se.address}|${a.side}`); // the first order claims the seat (only once it succeeded)
        const usdOut = takeUsd - (a.way === "buy" ? restEscrow : 0n);
        return { signature: this.emitTx(takeQ > 0n ? [placed(usdOut), ...this.bookEvents(se, a.side)] : [placed(usdOut)]) };
      }
      case "cancelLimit": {
        if (a.orders && a.orders.length === 0) fail("BadParams", "no orders to cancel");
        const mine = [...this.limitOrders.values()].filter((o) => o.owner === a.owner && o.series === a.series && o.side === a.side && (!a.orders || a.orders.includes(o.id)));
        let usdBack = 0n, baseBack = 0n;
        for (const o of mine) {
          const w = this.wallet(o.owner);
          if (o.way === "buy") (w.tusd += o.escrow), (usdBack += o.escrow);
          else (this.bal(w, o.series)[o.side] += o.escrow), (baseBack += o.escrow);
          this.limitOrders.delete(o.id);
        }
        return { signature: this.emitTx(mine.length ? [{ type: "order_cancelled", series: a.series, side: a.side, owner: a.owner, base: s(baseBack), usd: s(usdBack) }] : []) };
      }
      case "withdrawFills":
        this.mustSeries(a.series);
        return { signature: this.emitTx([]) };
      case "sellLong":
      case "sellShort": {
        const se = this.mustSeries(a.series);
        const side = sideOf(a.type);
        const q = this.q(a.q);
        const w = this.wallet(a.owner);
        const b = this.bal(w, se.address);
        if (b[side] < q) fail("InsufficientFunds", "not enough tokens");
        const { amount, avg } = this.fill(se, side, "sell", q, a.minPrice ? BigInt(a.minPrice) : undefined);
        b[side] -= q;
        w.tusd += amount;
        const signature = this.emitTx([
          { type: "sold", series: se.address, side, owner: a.owner, q: s(q), price: s(avg), proceeds: s(amount), daily: false, venue: "phoenix" },
          ...this.bookEvents(se, side),
        ]);
        return { signature };
      }
      case "streamOut": {
        const se = this.mustSeries(a.series);
        const q = this.q(a.q);
        if (q % 100n !== 0n) fail("NotLot");
        const w = this.wallet(a.owner);
        const b = this.bal(w, se.address);
        if (b[a.side] < q) fail("InsufficientFunds", "not enough tokens");
        b[a.side] -= q;
        const { p, paidNow } = this.openPosition(se, a.owner, a.payee ?? a.owner, a.owner, a.side, q, a.daily ?? true);
        const signature = this.emitTx([
          { type: "position_opened", series: se.address, position: p.address, owner: a.owner, side: a.side, q: s(q), paidNow: s(paidNow), daily: p.daily },
        ]);
        return { signature, created: p.address };
      }
      case "collect": {
        const p = this.positions.get(a.position) ?? fail("NotFound", "unknown position");
        if (p.closed) fail("PositionClosed");
        const se = this.series.get(p.series)!;
        const ow = owed(this.math(se), p.side, p.q);
        // paid can exceed owed for a non-daily position seeded with an openedK past the current k
        // (fresh wallets after a demo rollover); never pay a negative amount, never lower paid
        const amount = maxB(0n, ow - p.paid);
        p.paid += amount;
        this.wallet(p.payee).tusd += amount;
        if (se.k >= se.n) p.closed = true;
        const signature = this.emitTx([
          { type: "claimed", series: se.address, position: p.address, payee: p.payee, amount: s(amount), owedTotal: s(ow) },
        ]);
        return { signature };
      }
      case "setPayout": {
        const p = this.positions.get(a.position) ?? fail("NotFound", "unknown position");
        if (p.owner !== a.owner) fail("NotOwner");
        if (p.closed) fail("PositionClosed");
        p.payee = a.payee;
        return { signature: this.emitTx([]) };
      }
      case "exitPosition": {
        const p = this.positions.get(a.position) ?? fail("NotFound", "unknown position");
        if (p.owner !== a.owner) fail("NotOwner");
        if (p.closed) fail("PositionClosed");
        const se = this.series.get(p.series)!;
        const w = this.wallet(a.owner);
        if (w.tusd < p.paid) fail("InsufficientFunds", `needs ${usd(s(p.paid))} to pay back`);
        const pre = this.walk(se.books[p.side].bids, p.q);
        if (pre.filled < p.q) fail("NotEnoughLiquidity");
        w.tusd -= p.paid;
        const { amount, avg } = this.fill(se, p.side, "sell", p.q);
        w.tusd += amount;
        p.closed = true;
        const signature = this.emitTx([
          { type: "unstreamed", series: se.address, position: p.address, owner: a.owner, q: s(p.q), repaid: s(p.paid) },
          { type: "sold", series: se.address, side: p.side, owner: a.owner, q: s(p.q), price: s(avg), proceeds: s(amount), daily: true, venue: "phoenix", position: p.address },
          ...this.bookEvents(se, p.side),
        ]);
        return { signature };
      }
      case "mintPair":
      case "redeemPair": {
        const se = this.mustSeries(a.series);
        const q = this.q(a.q);
        if (q % 100n !== 0n) fail("NotLot");
        const w = this.wallet(a.owner);
        const b = this.bal(w, se.address);
        if (a.type === "mintPair") {
          const cost = ceilDiv(q * se.cap, U);
          if (w.tusd < cost) fail("InsufficientFunds");
          w.tusd -= cost;
          b.long += q;
          b.short += q;
          return { signature: this.emitTx([{ type: "pair_minted", series: se.address, owner: a.owner, q: s(q), amount: s(cost) }]) };
        }
        if (b.long < q || b.short < q) fail("InsufficientFunds", "needs both sides");
        const value = (q * se.cap) / U;
        b.long -= q;
        b.short -= q;
        w.tusd += value;
        return { signature: this.emitTx([{ type: "pair_redeemed", series: se.address, owner: a.owner, q: s(q), amount: s(value) }]) };
      }
      case "settleTokens": {
        const se = this.mustSeries(a.series);
        if (se.k < se.n) fail("MonthNotFinal");
        const q = this.q(a.q);
        const w = this.wallet(a.owner);
        const b = this.bal(w, se.address);
        if (b[a.side] < q) fail("InsufficientFunds");
        const amount = settleValue(this.math(se), a.side, q);
        b[a.side] -= q;
        w.tusd += amount;
        return { signature: this.emitTx([{ type: "settled_tokens", series: se.address, owner: a.owner, side: a.side, q: s(q), amount: s(amount) }]) };
      }
      case "createIntent": {
        const se = this.mustSeries(a.series);
        const q = this.q(a.q);
        if (q % TRADE_LOT !== 0n) fail("NotTradeLot");
        if (se.k >= se.n) fail("MonthFinal");
        if (a.expiry <= now) fail("IntentExpired");
        // same as the program's check_price on trigger_value: on the $0.01 tick and above 0
        // ("always" = above $0.01, OWN_PRICE_TRIGGER in @embr/client)
        const tv = BigInt(a.triggerValue);
        if (tv % TICK !== 0n) fail("ValueOffTick");
        if (tv <= 0n || tv > P_MAX) fail("ValueOutOfRange", "the trigger must be above $0 (use $0.01 for always)");
        const maxPrice = BigInt(a.maxPrice);
        // the program's check_trade runs check_price on max_price too
        if (maxPrice % TICK !== 0n) fail("ValueOffTick");
        if (maxPrice <= 0n || maxPrice > P_MAX) fail("ValueOutOfRange");
        const escrow = ceilDiv(maxPrice * q, U);
        const w = this.wallet(a.owner);
        if (w.tusd < escrow) fail("InsufficientFunds", `needs ${usd(s(escrow))} in escrow`);
        w.tusd -= escrow;
        const nonce = BigInt(3_000_000 + this.txCounter);
        const it: Intent = {
          address: addr(`intent:${a.owner}:${nonce}`), owner: a.owner, series: se.address, nonce, positionNonce: nonce + 1n, side: a.side, q,
          triggerKind: a.triggerKind, triggerValue: BigInt(a.triggerValue), maxPrice, daily: a.daily ?? true, expiry: a.expiry,
          createdDay: this.gpus.get(se.gpu)!.nextDay, escrow, state: "open",
        };
        this.intents.set(it.address, it);
        const signature = this.emitTx([{ type: "intent_created", intent: it.address, owner: a.owner, series: se.address }]);
        return { signature, created: it.address };
      }
      case "cancelIntent": {
        const it = this.intents.get(a.intent) ?? fail("NotFound", "unknown intent");
        if (it.owner !== a.owner) fail("NotOwner");
        if (it.state !== "open") fail("IntentExpired", "the intent is no longer open");
        this.wallet(it.owner).tusd += it.escrow;
        it.escrow = 0n;
        it.state = "cancelled";
        return { signature: this.emitTx([{ type: "intent_cancelled", intent: it.address, owner: it.owner, series: it.series }]) };
      }
      case "executeIntent": {
        const it = this.intents.get(a.intent) ?? fail("NotFound", "unknown intent");
        return { signature: this.executeIntent(it) };
      }
      case "createAgentAllowance": {
        const w = this.wallet(a.owner);
        const budget = BigInt(a.budget);
        if (budget <= 0n) fail("ZeroAmount");
        if (w.tusd < budget) fail("InsufficientFunds", "the budget is escrowed up front");
        if (a.endTs <= now) fail("AllowanceExpired");
        const address = addr(`allowance:${a.owner}:${a.agent}`);
        const old = this.allowances.get(address);
        if (old && !old.revoked) fail("BadRequest", "this agent already has a pocket: update or disconnect it");
        w.tusd -= budget;
        const al: Allowance = {
          address, owner: a.owner, agent: a.agent, agentLabel: "Agent", budget, spent: 0n, escrow: budget, capPerTrade: BigInt(a.capPerTrade),
          tradesPerDay: a.tradesPerDay, tradesToday: 0, dayStartTs: Math.floor(now / 86400) * 86400, endTs: a.endTs, revoked: false, createdTs: now,
        };
        this.allowances.set(address, al);
        const signature = this.emitTx([{ type: "allowance_created", allowance: address, owner: a.owner, agent: a.agent, budget: s(budget) }]);
        return { signature, created: address };
      }
      case "updateAgentAllowance": {
        const al = this.allowances.get(a.allowance) ?? fail("NotFound", "unknown allowance");
        if (al.owner !== a.owner) fail("NotOwner");
        if (al.revoked) fail("AllowanceRevoked");
        const w = this.wallet(a.owner);
        if (a.budget !== undefined) {
          const nb = BigInt(a.budget);
          if (nb < al.spent) fail("BadRequest", "budget below what is already spent");
          const delta = nb - al.budget;
          if (delta > 0n && w.tusd < delta) fail("InsufficientFunds");
          w.tusd -= delta;
          al.escrow += delta;
          al.budget = nb;
        }
        if (a.capPerTrade !== undefined) al.capPerTrade = BigInt(a.capPerTrade);
        if (a.tradesPerDay !== undefined) al.tradesPerDay = a.tradesPerDay;
        if (a.endTs !== undefined) al.endTs = a.endTs;
        // on-chain: revoke_allowance + create_allowance in one transaction (no update instruction in DESIGN v0)
        return { signature: this.emitTx([]) };
      }
      case "revokeAgentAllowance": {
        const al = this.allowances.get(a.allowance) ?? fail("NotFound", "unknown allowance");
        if (al.owner !== a.owner) fail("NotOwner");
        if (al.revoked) fail("AllowanceRevoked");
        const refunded = al.escrow;
        this.wallet(al.owner).tusd += refunded;
        al.escrow = 0n;
        al.revoked = true;
        for (const p of this.approvals.values()) if (p.allowance === al.address && p.state === "pending") p.state = "rejected";
        return { signature: this.emitTx([{ type: "allowance_revoked", allowance: al.address, owner: al.owner, agent: al.agent, refunded: s(refunded) }]) };
      }
      case "agentTrade":
        return this.agentTrade(a);
      case "approveAgentTrade": {
        const ap = this.approvals.get(a.approval) ?? fail("NotFound", "unknown approval");
        if (ap.owner !== a.owner) fail("NotOwner");
        const st = this.approvalState(ap);
        if (st === "expired") fail("ApprovalExpired");
        if (st !== "pending") fail("BadRequest", `approval is ${st}`);
        const al = this.allowances.get(ap.allowance)!;
        if (al.revoked) fail("AllowanceRevoked");
        const se = this.mustSeries(ap.series);
        const pre = this.walk(se.books[ap.side].asks, ap.q, ap.maxPrice);
        if (pre.filled < ap.q) fail("PriceAboveMax");
        if (ceilDiv(pre.num, U) > al.escrow) fail("EscrowShort");
        const { amount, avg } = this.fill(se, ap.side, "buy", ap.q, ap.maxPrice);
        al.escrow -= amount;
        al.spent += amount;
        ap.state = "executed";
        const evs: Ev[] = [{ type: "approval_executed", approval: ap.id, allowance: al.address, owner: al.owner, cost: s(amount) }];
        evs.push(...this.deliverAgent(se, al, ap.side, ap.q, avg, amount, ap.daily));
        evs.push(...this.bookEvents(se, ap.side));
        return { signature: this.emitTx(evs) };
      }
      case "betForecast": {
        const f = this.forecasts.get(a.id) ?? fail("NotFound", "unknown forecast");
        const amount = BigInt(a.amountUsd);
        const pre = this.forecastPreview(f, a.side, amount);
        if (pre.error) fail(pre.error);
        const w = this.wallet(a.owner);
        if (w.tusd < amount) fail("InsufficientFunds");
        w.tusd -= amount;
        const shares = BigInt(pre.shares);
        const h = w.forecasts.get(f.id) ?? { yes: 0n, no: 0n };
        h[a.side] += shares;
        w.forecasts.set(f.id, h);
        const impact = BigInt(pre.avgPrice) - (a.side === "yes" ? f.yes : U - f.yes);
        f.yes = a.side === "yes" ? minB(U - TICK, f.yes + 2n * impact) : maxB(TICK, f.yes - 2n * impact);
        f.liquidity += amount;
        return { signature: this.emitTx([{ type: "forecast_bet", id: f.id, owner: a.owner, side: a.side, amountUsd: s(amount), shares: s(shares) }]) };
      }
      case "settleForecast": {
        const f = this.forecasts.get(a.id) ?? fail("NotFound", "unknown forecast");
        if (f.state === "settled") fail("ForecastClosed");
        const fix = this.gpus.get(f.gpu)!.fixes.get(f.resolveDay);
        if (!fix) fail("ForecastNotResolvable", "embr's price for that day is not posted yet");
        f.outcome = (f.compare === "above" ? fix!.value > f.strike : fix!.value < f.strike) ? "yes" : "no";
        f.state = "settled";
        f.yes = f.outcome === "yes" ? U : 0n;
        const signature = this.emitTx([{ type: "forecast_settled", id: f.id, outcome: f.outcome, value: s(fix!.value) }]);
        f.settleSignature = signature;
        return { signature };
      }
      case "redeemForecast": {
        const f = this.forecasts.get(a.id) ?? fail("NotFound", "unknown forecast");
        if (f.state !== "settled") fail("ForecastNotSettled");
        const w = this.wallet(a.owner);
        const h = w.forecasts.get(f.id);
        const win = h ? h[f.outcome!] : 0n;
        if (!h || win === 0n) fail("NothingToRedeem");
        w.tusd += win;
        w.forecasts.delete(f.id);
        return { signature: this.emitTx([]) };
      }
      default:
        return fail("BadRequest", `unknown action type ${(a as { type: string }).type}`);
    }
  }

  private rollAgentDay(al: Allowance): void {
    const now = this.now();
    if (now >= al.dayStartTs + 86400) {
      al.dayStartTs = Math.floor(now / 86400) * 86400;
      al.tradesToday = 0;
    }
  }

  private deliverAgent(se: Series, al: Allowance, side: Side, q: bigint, avg: bigint, cost: bigint, daily: boolean): Ev[] {
    if (daily) {
      const { p, paidNow } = this.openPosition(se, al.owner, al.owner, al.owner, side, q, true);
      return [
        { type: "agent_trade", allowance: al.address, owner: al.owner, agent: al.agent, series: se.address, side, q: s(q), price: s(avg), cost: s(cost), daily: true, position: p.address },
        { type: "position_opened", series: se.address, position: p.address, owner: al.owner, side, q: s(q), paidNow: s(paidNow), daily: true },
      ];
    }
    this.bal(this.wallet(al.owner), se.address)[side] += q;
    return [{ type: "agent_trade", allowance: al.address, owner: al.owner, agent: al.agent, series: se.address, side, q: s(q), price: s(avg), cost: s(cost), daily: false }];
  }

  private agentTrade(a: Extract<MockAction, { type: "agentTrade" }>): { signature: string; created?: string } {
    const al = this.allowances.get(a.allowance) ?? fail("NotFound", "unknown allowance");
    const se = this.mustSeries(a.series);
    const q = this.q(a.q);
    const maxPrice = BigInt(a.maxPrice);
    const daily = a.daily ?? true;
    this.rollAgentDay(al);
    const refuse = (reason: ErrorCode, detail: string): never => {
      this.emitTx([
        { type: "agent_refused", allowance: al.address, owner: al.owner, agent: al.agent, series: se.address, side: a.side, q: s(q), reason, detail },
      ]);
      return fail(reason, detail);
    };
    if (al.revoked) refuse("AllowanceRevoked", "the owner disconnected this agent");
    if (this.now() >= al.endTs) refuse("AllowanceExpired", "the pocket's end date has passed");
    if (al.tradesToday >= al.tradesPerDay) refuse("TradesPerDayExceeded", `already ${al.tradesToday} trades today`);
    if (q % TRADE_LOT !== 0n) refuse("NotTradeLot", "size is not a multiple of 0.01 token");
    const w = this.walk(se.books[a.side].asks, q, maxPrice);
    if (w.filled < q) refuse("PriceAboveMax", "the book cannot fill at that price");
    const cost = ceilDiv(w.num, U);
    if (cost > al.escrow) refuse("EscrowShort", `costs ${usd(s(cost))}, only ${usd(s(al.escrow))} left in the pocket`);
    if (cost > al.capPerTrade) {
      const ap: Approval = {
        id: addr(`approval:${al.address}:${this.txCounter + 1}`), allowance: al.address, owner: al.owner, agent: al.agent, series: se.address, side: a.side,
        q, maxPrice, daily, reason: `This trade costs about ${usd(s(cost))}, above your ${usd(s(al.capPerTrade))} cap per trade.`, expiresTs: this.now() + 900, state: "pending",
      };
      this.approvals.set(ap.id, ap);
      const signature = this.emitTx([
        { type: "agent_approval_needed", approval: ap.id, allowance: al.address, owner: al.owner, agent: al.agent, series: se.address, side: a.side, q: s(q), maxPrice: s(maxPrice), reason: ap.reason, expiresTs: ap.expiresTs, approveUrl: `${WEB_BASE}/approve/${ap.id}` },
      ]);
      return { signature, created: ap.id };
    }
    const { amount, avg } = this.fill(se, a.side, "buy", q, maxPrice);
    al.escrow -= amount;
    al.spent += amount;
    al.tradesToday += 1;
    const evs = this.deliverAgent(se, al, a.side, q, avg, amount, daily);
    evs.push(...this.bookEvents(se, a.side));
    const signature = this.emitTx(evs);
    const created = (evs[0] as { position?: string }).position;
    return created ? { signature, created } : { signature };
  }

  private executeIntent(it: Intent): string {
    const se = this.series.get(it.series)!;
    const g = this.gpus.get(se.gpu)!;
    if (it.state !== "open") return fail("IntentExpired", "the intent is no longer open");
    if (this.now() > it.expiry) return fail("IntentExpired");
    const fix = g.fixes.get(g.nextDay - 1);
    if (!fix || fix.day < it.createdDay || fix.status === "carried") return fail("FixTooOld", "no new price since the intent was set");
    const met = it.triggerKind === "above" ? fix.value >= it.triggerValue : fix.value <= it.triggerValue;
    if (!met) return fail("IntentNotTriggered");
    const { amount, avg } = this.fill(se, it.side, "buy", it.q, it.maxPrice);
    const refund = it.escrow - amount;
    const w = this.wallet(it.owner);
    w.tusd += refund;
    const evs: Ev[] = [];
    if (it.daily) {
      const { p, paidNow } = this.openPosition(se, it.owner, it.owner, KEEPER, it.side, it.q, true);
      evs.push({ type: "position_opened", series: se.address, position: p.address, owner: it.owner, side: it.side, q: s(it.q), paidNow: s(paidNow), daily: true });
    } else {
      this.bal(w, se.address)[it.side] += it.q;
    }
    it.escrow = 0n;
    it.state = "executed";
    evs.unshift({ type: "intent_executed", intent: it.address, owner: it.owner, series: se.address, price: s(avg), q: s(it.q), fixDay: fix.day, fixValue: s(fix.value), spent: s(amount) });
    evs.push(...this.bookEvents(se, it.side));
    const signature = this.emitTx(evs);
    it.executedSignature = signature;
    return signature;
  }

  // =========================================================================
  // Scripted demo day

  /** Advance the demo by one day: fix, apply, requote, keeper pays daily positions, intents fire. */
  tick(): { k: number; series: string } {
    const now = this.now();
    const dg = this.gpus.get("dH100")!;
    let se = this.series.get(this.demoSeries)!;

    if (se.k >= se.n) {
      // rollover: list next demo month, keeper moves on
      const next = this.listSeries("dH100", se.month + 1);
      this.requote(next, false);
      this.seedTrades(next);
      this.demoSeries = next.address;
      this.emitTx([
        { type: "series_listed", series: next.address, gpu: "dH100", month: next.month, floor: s(next.floor), cap: s(next.cap), bandGrade: next.bandGrade },
        { type: "markets_set", series: next.address, longMarket: next.markets.long, shortMarket: next.markets.short },
        { type: "demo_rollover", gpu: "dH100", month: next.month, series: next.address },
      ]);
      se = next;
    }

    // fix for the next demo day: small walk from the last value
    const last = dg.fixes.get(dg.nextDay - 1)!.value;
    let v = last + BigInt(randInt(this.r, -3, 3)) * TICK;
    if (v < usdToMicro(4.2)) v = usdToMicro(4.2);
    if (v > usdToMicro(5.1)) v = usdToMicro(5.1);
    const writer: Writer = (dg.nextDay - dg.firstDay) % 5 === 4 ? "standby" : "cre";
    this.postFix(dg, dg.nextDay, v, writer, now, true);
    this.demoLastTickTs = now;

    this.syncSeries(se, true);
    this.requote(se, true);

    // keeper: claim_many for daily positions in the demo series
    for (const p of this.positions.values()) {
      if (p.series !== se.address || p.closed || !p.daily) continue;
      const ow = owed(this.math(se), p.side, p.q);
      const amount = maxB(0n, ow - p.paid);
      if (amount === 0n && se.k < se.n) continue;
      p.paid += amount;
      this.wallet(p.payee).tusd += amount;
      if (se.k >= se.n) p.closed = true;
      this.emitTx([{ type: "claimed", series: se.address, position: p.address, payee: p.payee, amount: s(amount), owedTotal: s(ow) }]);
    }

    // anyone: execute triggered intents, expire stale ones
    for (const it of this.intents.values()) {
      if (it.state !== "open") continue;
      if (now > it.expiry) {
        this.wallet(it.owner).tusd += it.escrow;
        it.escrow = 0n;
        it.state = "expired";
        this.emitTx([{ type: "intent_expired", intent: it.address, owner: it.owner, series: it.series }]);
        continue;
      }
      if (this.series.get(it.series)!.gpu !== "dH100") continue;
      try {
        this.executeIntent(it);
      } catch {
        /* not triggered or not fillable yet */
      }
    }

    // real indexes: post any day whose 00:30 UTC post time has passed (keeps a long-running mock honest)
    for (const id of ["H100", "H200", "B200"] as RealGpuId[]) {
      const g = this.gpus.get(id)!;
      while ((g.nextDay + 1) * 86400 + 1800 <= now) {
        const lv = g.fixes.get(g.nextDay - 1)!.value;
        this.postFix(g, g.nextDay, lv + BigInt(randInt(this.r, -2, 2)) * TICK, "cre", now, true);
        for (const rs of this.series.values()) if (rs.gpu === id) this.syncSeries(rs, true);
      }
    }
    // the maker refreshes real books (sizes move, prices follow the index)
    for (const rs of this.series.values()) if (!rs.demo && rs.k < rs.n) this.requote(rs, true);

    return { k: se.k, series: se.address };
  }
}

