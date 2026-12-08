// Route payload builders for the live API: pure functions of the LiveState (plus a clock), so
// they are tested against recorded accounts without any network. Shapes: docs/CONTRACT.md 5.
import { CLIENT_VERSION, CONTRACT_VERSION, CRE_COPY, EXPLORER_ADDRESS, EXPLORER_MARKET, EXPLORER_TX, PHOENIX_PROGRAM_ID, REAL_GPUS } from "@embr/client/src/constants";
import { isoDate, monthLabel, usd } from "@embr/client/src/format";
import { type SeriesMath, clamp, coneBounds, fairValue, owed, ringFromSlots, seriesMath, settleValue, sync } from "@embr/client/src/math";
import { gpuLabel, isDemoGpu, realGpuOf, tokenName, tokenSymbol } from "@embr/client/src/registry";
import type {
  AllowanceItem, ApprovalItem, BookResponse, CloudState, ConfigResponse, ExplainResponse, GpuId, HoldingsResponse, IndexHistory, IndexToday,
  IntentItem, MethodResponse, PositionItem, QuotesResponse, SeriesDetail, SeriesFix, SeriesItem, SeriesQuote, SeriesStatus, Side, StatsResponse,
  StatusResponse, TradeItem,
} from "@embr/client/src/types";
import { CLOUD_INFO, PANELS, methodHash } from "@embr/sources";
import type { AllowanceState, ApprovalState, GpuState, IntentState, PositionState, RingFix, SeriesState } from "./chain";
import { latestFix } from "./chain";
import type { EvidenceDoc } from "./evidence";
import { demoEvidenceUrl, evidenceUrl } from "./evidence";
import { type BookSide, CLASSIC_RENT, type TradeContext, tradePreview } from "@embr/client/src/previews";
import type { LiveState } from "./state";
import { emptyPreview, REJECTED_REASON } from "./ingest";
import { decodeOrders } from "@embr/phoenix";
import type { OpenOrderItem, OrdersResponse, UnsettledFunds } from "@embr/client/src/types";

/** Same id format as @embr/client actions.orderRef: "b-<ticks>-<seq>" / "a-<ticks>-<seq>". */
const orderRef = (o: { side: "bid" | "ask"; priceInTicks: bigint; orderSequenceNumber: bigint }) =>
  `${o.side === "bid" ? "b" : "a"}-${o.priceInTicks}-${o.orderSequenceNumber}`;

export interface ViewOptions {
  evidenceBase: string;
  publicRpcHttp: string;
  publicRpcWs: string;
  publicRpcFallbackHttp: string;
  publicRpcFallbackWs: string;
  privyAppId: string;
  turnstileSiteKey: string | null;
  mcpUrl: string;
  webBase: string;
  ourAddresses: string[];
  /** Fallback tUSD mint before Config exists. */
  usdMintFallback?: string;
  agentLabels?: Record<string, string>;
}

const s = (v: bigint | number) => v.toString();
const GPU_ORDER: GpuId[] = ["H100", "H200", "B200", "dH100", "dH200", "dB200"];
const gpuRank = (id: GpuId) => {
  const i = GPU_ORDER.indexOf(id);
  return i < 0 ? 99 : i;
};

// ---------------------------------------------------------------------------------------------
// Clock helpers (each GpuIndex has its own clock: DESIGN.md section 2)

export const dayStart = (g: Pick<GpuState, "epochTs" | "epochDay" | "daySecs">, d: number): number => g.epochTs + (d - g.epochDay) * g.daySecs;

/** When the next fix for this index is expected on-chain. Real days post at 00:30 UTC after the
 *  day ends; demo days right after they end. Never in the past (an overdue fix is "any minute"). */
export function nextFixTs(g: GpuState, now: number): number {
  const d = g.hasFirst ? g.nextDay : g.firstDay;
  const t = dayStart(g, d + 1) + (g.demo ? 5 : 1800);
  return t > now ? t : now + (g.demo ? 5 : 60);
}

// ---------------------------------------------------------------------------------------------
// Series math (synced view: what the program's sync would apply now)

export interface SyncedSeries {
  math: SeriesMath;
  applied: { k: number; day: number; x: bigint; c: bigint; forced: boolean }[];
}

export function syncedSeries(st: LiveState, se: SeriesState, now: number): SyncedSeries {
  const base = seriesMath({ n: se.n, floor: se.floor, cap: se.cap, k: se.k, s: se.s, lastX: se.lastX });
  const g = st.gpuOfSeries(se);
  if (!g || base.k >= base.n) return { math: base, applied: [] };
  const ring = ringFromSlots(g.ring.map((f) => ({ day: f.day, value: f.value })));
  try {
    const r = sync(base, { startDay: se.startDay, startTs: se.startTs, daySecs: se.daySecs }, now, 255, ring);
    return { math: r.series, applied: r.applied };
  } catch {
    return { math: base, applied: [] };
  }
}

export function seriesStatus(se: SeriesState, m: SeriesMath, now: number): SeriesStatus {
  if (m.k >= m.n) return "final";
  if (now < se.startTs) return "upcoming";
  return "active";
}

const latestX = (st: LiveState, se: SeriesState, m: SeriesMath): bigint => {
  const g = st.gpuOfSeries(se);
  return g && g.hasFirst ? g.lastValue : m.lastX;
};

function bookSide(st: LiveState, se: SeriesState, side: Side): BookSide | undefined {
  const b = st.book(se, side);
  return b ? { market: b.market, header: b.decoded.header, book: b.decoded.book, takerFeeBps: b.decoded.market.takerFeeBps } : undefined;
}

/** The client's preview context (packages/client/src/previews.ts) built from the live index, so
 *  POST /v1/preview, ApprovalItem.preview and the UI's own previews share one implementation.
 *  Rent comes from the cluster's table once loaded (st.rent). Without known ATAs they count as
 *  missing (an upper bound, e.g. approval views); POST /v1/preview passes the owner's real ATAs. */
export function tradeContext(
  st: LiveState,
  se: SeriesState,
  now: number,
  balances?: TradeContext["balances"],
  extra?: { rent?: TradeContext["rent"]; missingAtas?: TradeContext["missingAtas"] },
): TradeContext {
  const { math } = syncedSeries(st, se, now);
  return {
    series: math,
    x: latestX(st, se, math),
    long: bookSide(st, se, "long"),
    short: bookSide(st, se, "short"),
    rent: extra?.rent ?? st.rent ?? CLASSIC_RENT,
    missingAtas: extra?.missingAtas ?? { long: true, short: true },
    balances,
    now,
  };
}

function quoteOf(st: LiveState, se: SeriesState, m: SeriesMath, now: number): SeriesQuote & { postedTs: number } {
  const fairL = fairValue(m, latestX(st, se, m));
  const fairS = se.cap - fairL;
  const L = st.book(se, "long");
  const S = st.book(se, "short");
  const pick = (v: bigint | null | undefined, fb: bigint) => s(v ?? fb);
  const g = st.gpuOfSeries(se);
  const postedTs = Math.max(L?.updatedTs ?? 0, S?.updatedTs ?? 0);
  const validUntil = postedTs ? postedTs + (g?.demo ? 120 : 600) : now;
  const hasBook = !!(L?.decoded.book.bestAsk && L.decoded.book.bestBid);
  return {
    bid: pick(L?.decoded.book.bestBid, fairL),
    ask: pick(L?.decoded.book.bestAsk, fairL),
    longPrice: pick(L?.decoded.book.bestAsk, fairL),
    shortPrice: pick(S?.decoded.book.bestAsk, fairS),
    shortBid: pick(S?.decoded.book.bestBid, fairS),
    shortAsk: pick(S?.decoded.book.bestAsk, fairS),
    validUntil,
    fresh: hasBook && now <= validUntil && m.k < m.n,
    postedTs,
  };
}

// ---------------------------------------------------------------------------------------------
// Config, health, status

export function configView(st: LiveState, o: ViewOptions, now: number): ConfigResponse {
  const cfg = st.snap.config;
  const tokens: ConfigResponse["tokens"] = [{ mint: cfg?.usdMint ?? o.usdMintFallback ?? "", name: "embr test dollar", symbol: "tUSD", side: "usd", series: null, gpu: null, demo: false }];
  for (const se of sortedSeries(st)) {
    const g = st.gpuOfSeries(se);
    if (!g) continue;
    for (const side of ["long", "short"] as Side[]) {
      tokens.push({ mint: side === "long" ? se.longMint : se.shortMint, name: tokenName(g.id, se.month, side), symbol: tokenSymbol(g.id, se.month, side), side, series: se.address, gpu: g.id, demo: g.demo });
    }
  }
  const gpus = [...st.snap.gpus].sort((a, b) => gpuRank(a.id) - gpuRank(b.id));
  const demo = gpus.find((g) => g.demo);
  const h100 = st.gpuById.get("H100") ?? gpus[0];
  return {
    clientVersion: CLIENT_VERSION,
    contractVersion: CONTRACT_VERSION,
    cluster: "devnet",
    programId: st.programId,
    phoenixProgramId: PHOENIX_PROGRAM_ID,
    usdMint: cfg?.usdMint ?? o.usdMintFallback ?? "",
    rpcHttp: o.publicRpcHttp,
    rpcWs: o.publicRpcWs,
    rpcFallbackHttp: o.publicRpcFallbackHttp,
    rpcFallbackWs: o.publicRpcFallbackWs,
    privyAppId: o.privyAppId,
    turnstileSiteKey: o.turnstileSiteKey,
    evidenceBase: o.evidenceBase,
    mcpUrl: o.mcpUrl,
    faucet: { tusd: s(cfg?.dripAmount ?? 0n), sol: s(cfg?.dripLamports ?? 0n), cooldownSecs: cfg?.dripPeriodSecs ?? 0 },
    tokens,
    explorer: { tx: EXPLORER_TX, address: EXPLORER_ADDRESS, market: EXPLORER_MARKET },
    gpus: gpus.map((g) => ({ id: g.id, realId: realGpuOf(g.id), label: gpuLabel(g.id), demo: g.demo, daySecs: g.daySecs, nextFixTs: nextFixTs(g, now) })),
    defaultGpu: "H100",
    demoId: demo ? demo.id : null,
    cre: CRE_COPY,
    nextFixTs: h100 ? nextFixTs(h100, now) : now + 3600,
    now,
    mock: false,
  };
}

export function statusView(st: LiveState, sseClients: number, now: number): StatusResponse {
  const lastFix: StatusResponse["lastFix"] = {};
  for (const g of st.snap.gpus) {
    const f = latestFix(g);
    if (f) lastFix[g.id] = { day: f.day, writer: f.writer, postedTs: f.postedTs };
  }
  return { ok: !!st.snap.config && st.lastRefreshError === null, lastFix, sseClients, rpcCreditsUsed: st.rpc ? st.rpc.requests : null, now };
}

// ---------------------------------------------------------------------------------------------
// Index

/** Series covering `day` for a demo index (its evidence lives under demo/<series>/). */
export function demoSeriesFor(st: LiveState, g: GpuState, day: number): string | null {
  if (!g.demo) return null;
  const se = st.snap.series.find((x) => x.gpuIndex === g.address && day >= x.startDay && day < x.startDay + x.n);
  return se?.address ?? null;
}

export function evidenceUrlFor(st: LiveState, o: ViewOptions, g: GpuState, day: number, hash?: string): string {
  const series = demoSeriesFor(st, g, day);
  return g.demo && hash ? demoEvidenceUrl(o.evidenceBase, g.id, day, hash, series) : evidenceUrl(o.evidenceBase, g.id, day, series);
}

const cloudState = (carry: string): CloudState => (carry === "FRESH" ? "ok" : carry === "HELD" ? "stale" : "failed");
const cloudLabel = (c: string) => (CLOUD_INFO as Record<string, { name: string; url: string }>)[c]?.name ?? c;
const cloudUrl = (c: string, fb: string) => (CLOUD_INFO as Record<string, { name: string; url: string }>)[c]?.url ?? fb;

export interface ReaderLive {
  provisional: string | null;
  readsSoFar: number;
}

export function indexToday(st: LiveState, o: ViewOptions, gpu: GpuId, now: number, ev: EvidenceDoc | null, live?: ReaderLive | null): IndexToday | null {
  const g = st.gpuById.get(gpu);
  if (!g) return null;
  const f = latestFix(g) ?? st.fixAt(gpu, g.nextDay - 1) ?? null;
  if (!f) return null;
  const prev = st.fixAt(gpu, f.day - 1) ?? null;
  let prevValue: string | null = prev ? s(prev.value) : null;
  if (!prevValue && !g.demo) {
    const seed = st.seeds[realGpuOf(gpu)];
    const last = seed?.points.filter((p) => p.day < f.day).at(-1);
    if (last) prevValue = s(last.value);
  }
  return {
    gpu,
    day: f.day,
    date: isoDate(f.day),
    value: s(f.value),
    prevValue,
    status: f.status,
    n: f.n,
    fresh: f.fresh,
    late: f.late,
    writer: f.writer,
    postedTs: f.postedTs,
    signature: st.fixSignature(gpu, f.day) ?? "",
    evidenceUrl: evidenceUrlFor(st, o, g, f.day, f.evidenceHash),
    evidenceHash: f.evidenceHash,
    methodHash: g.methodHash,
    clouds: ev
      ? ev.clouds.map((c) => ({ cloud: c.cloud, label: cloudLabel(c.cloud), price: c.day_value_u === null ? null : String(c.day_value_u), state: cloudState(c.carry), reads: c.reads_ok, url: cloudUrl(c.cloud, c.url) }))
      : [],
    live: live ?? { provisional: null, readsSoFar: 0 },
    nextFixTs: nextFixTs(g, now),
  };
}

export function indexHistory(st: LiveState, gpu: GpuId, from?: number, to?: number, evidence?: (hash: string) => EvidenceDoc | null): IndexHistory | null {
  const g = st.gpuById.get(gpu);
  if (!g) return null;
  const points: IndexHistory["points"] = [];
  const gaps: IndexHistory["gaps"] = [];
  const onchain = st.fixHistory(gpu);
  const firstOnchain = onchain[0]?.day ?? (g.hasFirst ? g.firstDay : null);
  if (!g.demo) {
    const seed = st.seeds[realGpuOf(gpu)];
    if (seed) {
      for (const p of seed.points) if (firstOnchain === null || p.day < firstOnchain) points.push({ day: p.day, date: isoDate(p.day), value: s(p.value), status: p.status, seeded: true, clouds: p.clouds });
      gaps.push(...seed.gaps.filter((x) => firstOnchain === null || x.from < firstOnchain));
      if (seed.until !== null && firstOnchain !== null && firstOnchain - 1 > seed.until) gaps.push({ from: seed.until + 1, to: firstOnchain - 1 });
    }
  }
  for (const f of onchain) {
    const p: IndexHistory["points"][number] = { day: f.day, date: isoDate(f.day), value: s(f.value), status: f.status, seeded: false, writer: f.writer };
    const sig = st.fixSignature(gpu, f.day);
    if (sig) p.signature = sig;
    const ev = evidence?.(f.evidenceHash);
    if (ev) p.clouds = Object.fromEntries(ev.clouds.map((c) => [c.cloud, c.day_value_u === null ? null : String(c.day_value_u)]));
    points.push(p);
  }
  // on-chain days missing from our history (never seen in the ring)
  for (let i = 1; i < onchain.length; i++) {
    const a = onchain[i - 1]!.day;
    const b = onchain[i]!.day;
    if (b - a > 1) gaps.push({ from: a + 1, to: b - 1 });
  }
  points.sort((a, b) => a.day - b.day);
  return {
    gpu,
    points: points.filter((p) => (from === undefined || p.day >= from) && (to === undefined || p.day <= to)),
    gaps: gaps.filter((x) => (from === undefined || x.to >= from) && (to === undefined || x.from <= to)).sort((a, b) => a.from - b.from),
  };
}

export function explainView(st: LiveState, gpu: GpuId, ev: EvidenceDoc | null): ExplainResponse | null {
  const g = st.gpuById.get(gpu);
  if (!g) return null;
  const f = latestFix(g);
  if (!f) return null;
  const clouds: ExplainResponse["clouds"] = (ev?.clouds ?? []).map((c) => {
    const ok = c.readings.filter((r) => r.state === "OK");
    const lastOk = ok[ok.length - 1] ?? c.readings[c.readings.length - 1];
    return {
      cloud: c.cloud,
      label: cloudLabel(c.cloud),
      price: c.day_value_u === null ? null : String(c.day_value_u),
      url: cloudUrl(c.cloud, c.url),
      fetchedAt: lastOk ? Math.floor(Date.parse(lastOk.fetched_at) / 1000) : null,
      state: cloudState(c.carry),
      inMedian: c.carry !== "OUT" && c.day_value_u !== null,
    };
  });
  const held = ev ? ev.clouds.filter((c) => c.carry === "HELD").length : 0;
  let note: string;
  if (f.status === "carried") note = "Too few clouds were read that day, so the previous price was carried forward.";
  else if (!ev) note = `Middle of ${f.n} cloud prices, rounded to the cent. The evidence file is not available yet.`;
  else note = `Middle of ${f.n} cloud prices, rounded to the cent.${held ? ` ${held} cloud${held > 1 ? "s" : ""} kept the last price it read (held).` : ""}`;
  return { gpu, day: f.day, date: isoDate(f.day), today: s(f.value), clouds, median: s(f.value), n: f.n, note };
}

export const METHOD_TEXT =
  "Every UTC hour embr reads each listed cloud's public on-demand price for one GPU-hour. A cloud with at least 12 good reads that day gets a day price (FRESH); " +
  "a cloud that misses keeps its last day price for up to 5 days (HELD). The daily value is the median of the FRESH and HELD prices, rounded to the cent. " +
  "Five or more FRESH clouds: full. Three or four: degraded. Fewer: the previous day's price is carried. The fix is written on-chain at about 00:30 UTC by embr's " +
  "Chainlink CRE workflow, or by the standby keeper if that run is missed. The evidence file for every day is public and its hash is on-chain, so anyone can recompute the value.";

export function methodView(st: LiveState, gpu: GpuId): MethodResponse | null {
  const g = st.gpuById.get(gpu);
  if (!g) return null;
  const panel = (PANELS as Record<string, string[]>)[realGpuOf(gpu)] ?? [];
  return {
    gpu,
    methodHash: g.methodHash || methodHash(),
    clouds: panel.map((c) => ({ cloud: c, label: cloudLabel(c), url: cloudUrl(c, "") })),
    rules: { minReads: 12, holdDays: 5, full: 5, degraded: 3, postUtc: "00:30", graceSecs: g.graceSecs },
    text: g.demo ? `${METHOD_TEXT} This demo index replays real days on a ${g.daySecs / 60}-minute clock.` : METHOD_TEXT,
  };
}

// ---------------------------------------------------------------------------------------------
// Series, quotes, book, trades

export function sortedSeries(st: LiveState): SeriesState[] {
  return [...st.snap.series].sort((a, b) => {
    const ga = st.gpuOfSeries(a);
    const gb = st.gpuOfSeries(b);
    return (ga ? gpuRank(ga.id) : 99) - (gb ? gpuRank(gb.id) : 99) || a.month - b.month;
  });
}

export function seriesItem(st: LiveState, se: SeriesState, now: number): SeriesItem | null {
  const g = st.gpuOfSeries(se);
  if (!g) return null;
  const { math: m } = syncedSeries(st, se, now);
  const c = coneBounds(m);
  const q = quoteOf(st, se, m, now);
  const { postedTs: _p, ...quote } = q;
  return {
    address: se.address,
    gpu: g.id,
    realGpu: realGpuOf(g.id),
    demo: g.demo,
    month: se.month,
    monthLabel: monthLabel(se.month),
    label: `${g.id} ${monthLabel(se.month)}`,
    startDay: se.startDay,
    startTs: se.startTs,
    daySecs: se.daySecs,
    n: se.n,
    k: m.k,
    floor: s(se.floor),
    cap: s(se.cap),
    x0: s(se.x0),
    bandGrade: se.bandGrade,
    s: s(m.s),
    lastX: m.k > 0 ? s(m.lastX) : null,
    longMint: se.longMint,
    shortMint: se.shortMint,
    vault: se.vault,
    markets: { long: se.longMarket, short: se.shortMarket },
    status: seriesStatus(se, m, now),
    fair: s(fairValue(m, latestX(st, se, m))),
    cone: { low: s(c.low), high: s(c.high) },
    quote,
    nextFixTs: nextFixTs(g, now),
  };
}

export function seriesList(st: LiveState, now: number, gpu?: string): SeriesItem[] {
  return sortedSeries(st)
    .filter((se) => !gpu || st.gpuOfSeries(se)?.id === gpu)
    .map((se) => seriesItem(st, se, now))
    .filter((x): x is SeriesItem => !!x);
}

export function seriesDetail(st: LiveState, address: string, now: number): SeriesDetail | null {
  const se = st.seriesByAddr.get(address);
  if (!se) return null;
  const item = seriesItem(st, se, now);
  const g = st.gpuOfSeries(se);
  if (!item || !g) return null;
  const { math: m } = syncedSeries(st, se, now);
  const fixes: SeriesFix[] = [];
  let lastX = se.x0;
  for (let k = 1; k <= m.k; k++) {
    const day = se.startDay + k - 1;
    const f: RingFix | undefined = st.fixAt(g.id, day);
    const forced = !f;
    const x = f ? f.value : lastX;
    lastX = x;
    fixes.push({ k, day, date: isoDate(day), x: s(x), c: s(clamp(x, se.floor, se.cap)), forced, status: f ? f.status : "carried", writer: f ? f.writer : null });
  }
  return { ...item, fixes };
}

export function quotesView(st: LiveState, address: string, now: number): QuotesResponse | null {
  const se = st.seriesByAddr.get(address);
  if (!se) return null;
  const { math: m } = syncedSeries(st, se, now);
  const q = quoteOf(st, se, m, now);
  const c = coneBounds(m);
  return {
    series: address, bid: q.bid, ask: q.ask, longPrice: q.longPrice, shortPrice: q.shortPrice, shortBid: q.shortBid, shortAsk: q.shortAsk,
    validUntil: q.validUntil, postedTs: q.postedTs, fair: s(fairValue(m, latestX(st, se, m))), cone: { low: s(c.low), high: s(c.high) },
  };
}

export function bookView(st: LiveState, address: string, side: Side, now: number): BookResponse | null {
  const se = st.seriesByAddr.get(address);
  if (!se) return null;
  const market = side === "long" ? se.longMarket : se.shortMarket;
  const b = st.book(se, side);
  const lv = (l: { price: bigint; size: bigint }) => ({ price: s(l.price), size: s(l.size) });
  const last = market ? (st.trades.get(market)?.[0]?.price ?? null) : null;
  if (!b) return { series: address, side, market, bids: [], asks: [], last, spread: null, updatedTs: now, openBook: false };
  const book = b.decoded.book;
  return {
    series: address,
    side,
    market,
    bids: book.bids.slice(0, 10).map(lv),
    asks: book.asks.slice(0, 10).map(lv),
    last,
    spread: book.spread === null ? null : s(book.spread),
    updatedTs: b.updatedTs,
    openBook: b.open,
  };
}

/** GET /v1/orders?owner= : resting limit orders and unwithdrawn fills of one wallet, over every market. */
export function ordersOf(st: LiveState, owner: string, now: number): OrdersResponse {
  const orders: OpenOrderItem[] = [];
  const unsettled: UnsettledFunds[] = [];
  const seats: OrdersResponse["seats"] = [];
  for (const b of st.books.values()) {
    const se = st.seriesByAddr.get(b.series);
    const g = se ? st.gpuOfSeries(se) : undefined;
    if (!se || !g) continue;
    const t = b.decoded.traders.find((x) => x.trader === owner);
    if (!t) continue; // no seat on this market
    seats.push({ series: se.address, side: b.side });
    for (const o of decodeOrders(b.data, { trader: owner, unixTimestamp: BigInt(now) })) {
      orders.push({ id: orderRef(o), series: se.address, gpu: g.id, month: se.month, side: b.side, way: o.side === "bid" ? "buy" : "sell", price: s(o.price), q: s(o.size) });
    }
    const h = b.decoded.header;
    const usd = t.quoteLotsFree * h.quoteLotSize;
    const q = t.baseLotsFree * h.baseLotSize;
    if (usd > 0n || q > 0n) unsettled.push({ series: se.address, side: b.side, usd: s(usd), q: s(q) });
  }
  return { orders, unsettled, seats };
}

export function tradesView(st: LiveState, address: string, side: Side | undefined, limit: number): TradeItem[] | null {
  const se = st.seriesByAddr.get(address);
  if (!se) return null;
  const pick = (m: string | null) => (m ? (st.trades.get(m) ?? []) : []);
  const list = side ? pick(side === "long" ? se.longMarket : se.shortMarket) : [...pick(se.longMarket), ...pick(se.shortMarket)].sort((a, b) => b.ts - a.ts);
  return list.slice(0, Math.max(1, Math.min(200, limit)));
}

// ---------------------------------------------------------------------------------------------
// Wallet views

export function positionItem(st: LiveState, p: PositionState, now: number): PositionItem | null {
  const se = st.seriesByAddr.get(p.series);
  const g = se ? st.gpuOfSeries(se) : undefined;
  if (!se || !g) return null;
  const { math: m } = syncedSeries(st, se, now);
  const ow = p.closed ? p.paid : owed(m, p.side, p.q);
  const final = m.k >= m.n;
  return {
    address: p.address,
    series: p.series,
    gpu: g.id,
    owner: p.owner,
    id: s(p.id),
    nonce: s(p.nonce),
    side: p.side,
    q: s(p.q),
    paid: s(p.paid),
    owed: s(ow),
    claimable: s(ow > p.paid ? ow - p.paid : 0n),
    daily: p.daily,
    closed: p.closed,
    payee: p.payee,
    rentPayer: p.rentPayer,
    openedK: p.openedK,
    nextPayTs: p.closed || final ? null : nextFixTs(g, now) + (g.demo ? 5 : 600),
  };
}

export function positionsOf(st: LiveState, owner: string, now: number): PositionItem[] {
  return st.snap.positions
    .filter((p) => p.owner === owner)
    .sort((a, b) => Number(a.closed) - Number(b.closed) || Number(b.id - a.id) || a.address.localeCompare(b.address))
    .map((p) => positionItem(st, p, now))
    .filter((x): x is PositionItem => !!x);
}

export function intentItem(st: LiveState, it: IntentState, now: number): IntentItem | null {
  const se = st.seriesByAddr.get(it.series);
  const g = se ? st.gpuOfSeries(se) : undefined;
  if (!g) return null;
  return {
    address: it.address, owner: it.owner, series: it.series, gpu: g.id, nonce: s(it.nonce), positionNonce: s(it.positionNonce), side: it.side, q: s(it.q),
    triggerKind: it.triggerKind, triggerValue: s(it.triggerValue), maxPrice: s(it.maxPrice), daily: it.daily, expiry: it.expiry, createdDay: it.createdDay,
    escrow: s(it.escrow), state: now >= it.expiry ? "expired" : "open",
  };
}

export function intentsOf(st: LiveState, owner: string, now: number): IntentItem[] {
  const open = st.snap.intents.filter((i) => i.owner === owner).map((i) => intentItem(st, i, now)).filter((x): x is IntentItem => !!x);
  const seen = new Set(open.map((i) => i.address));
  const hist = [...st.intentHistory.values()].filter((i) => i.owner === owner && !seen.has(i.address));
  const rank = { open: 0, executed: 1, cancelled: 2, expired: 3 };
  return [...open, ...hist].sort((a, b) => rank[a.state] - rank[b.state] || Number(BigInt(b.nonce) - BigInt(a.nonce)));
}

export function activityView(st: LiveState, wallet: string | undefined, limit: number) {
  const lim = Math.max(1, Math.min(200, limit));
  const list = wallet ? st.activity.filter((a) => a.who.includes(wallet)) : st.activity;
  return list.slice(0, lim).map((a) => a.item);
}

export function statsView(st: LiveState, o: ViewOptions, now: number): StatsResponse {
  const ours = new Set([...o.ourAddresses, ...(st.snap.config ? [st.snap.config.admin, ...st.snap.config.faucetOperators] : []), ...st.snap.gpus.flatMap((g) => g.posters)]);
  const wallets = new Set<string>();
  for (const w of st.counters.wallets) if (!ours.has(w)) wallets.add(w);
  for (const p of st.snap.positions) if (!ours.has(p.owner)) wallets.add(p.owner);
  for (const i of st.snap.intents) if (!ours.has(i.owner)) wallets.add(i.owner);
  for (const a of st.snap.allowances) if (!ours.has(a.owner)) wallets.add(a.owner);
  let paid = 0n;
  for (const p of st.snap.positions) if (!ours.has(p.owner)) paid += p.paid;
  const claimed = BigInt(st.counters.claimedTotal || "0");
  let fixes = 0;
  for (const g of st.snap.gpus) fixes += st.fixHistory(g.id).filter((f) => f.status !== "carried").length;
  return {
    wallets: wallets.size,
    positions: st.snap.positions.filter((p) => !p.closed && !ours.has(p.owner)).length,
    paidOutTotal: s(paid > claimed ? paid : claimed),
    fixesPosted: fixes,
    intentsExecuted: st.counters.intentsExecuted,
    agentTrades: st.counters.agentTrades,
    excludesOurAddresses: true,
    asOf: now,
  };
}

// ---------------------------------------------------------------------------------------------
// Agent

export function allowanceItem(st: LiveState, o: ViewOptions, a: AllowanceState, now: number): AllowanceItem {
  const rolled = now >= a.dayStartTs + 86_400;
  const state = now >= a.endTs ? "expired" : a.escrow === 0n ? "exhausted" : "active";
  return {
    address: a.address, owner: a.owner, agent: a.agent, agentLabel: o.agentLabels?.[a.agent] ?? "Agent", budget: s(a.budget), spent: s(a.spent), escrow: s(a.escrow),
    capPerTrade: s(a.capPerTrade), tradesPerDay: a.tradesPerDay, tradesToday: rolled ? 0 : a.tradesToday, dayStartTs: a.dayStartTs, endTs: a.endTs,
    revoked: false, createdTs: a.createdTs, state,
    pendingApprovals: st.snap.approvals.filter((p) => p.allowance === a.address && now < p.expiresTs).map((p) => p.address),
  };
}

export function allowancesOf(st: LiveState, o: ViewOptions, owner: string, now: number): AllowanceItem[] {
  const live = st.snap.allowances.filter((a) => a.owner === owner).map((a) => allowanceItem(st, o, a, now));
  const seen = new Set(live.map((a) => a.address));
  // revoked pockets are closed on-chain; the relay keeps them as history
  const hist = [...st.allowanceHistory.values()].filter((a) => a.owner === owner && !seen.has(a.address));
  return [...live, ...hist];
}

export function approvalReason(a: AllowanceState, cost: bigint, now: number): string {
  if (cost > a.capPerTrade) return `Costs about ${usd(cost)}, above the ${usd(a.capPerTrade)} per-trade cap.`;
  const today = now >= a.dayStartTs + 86_400 ? 0 : a.tradesToday;
  if (today >= a.tradesPerDay) return "The agent already used today's trades.";
  if (now >= a.endTs) return "The agent's pocket has ended.";
  return "Needs your approval.";
}

export function approvalView(st: LiveState, id: string, now: number): ApprovalItem | null {
  const p: ApprovalState | undefined = st.snap.approvals.find((x) => x.address === id);
  if (!p) {
    // closed on-chain: executed (marked by the relay) or expired and closed
    const h = st.approvalHistory.get(id);
    return h ? { ...h, state: h.state === "pending" ? "expired" : h.state } : null;
  }
  const a = st.snap.allowances.find((x) => x.address === p.allowance);
  const se = st.seriesByAddr.get(p.series);
  const g = se ? st.gpuOfSeries(se) : undefined;
  if (!se || !g) return null;
  // the pocket was disconnected (revoke_allowance closed it) while this request waited: approve_trade
  // can no longer run, so it reads as rejected (no book walk), owner and agent kept from history
  const gone = a ? undefined : st.allowanceHistory.get(p.allowance);
  const preview = a ? tradePreview(tradeContext(st, se, now), { side: p.side, action: "buy", q: p.q, daily: p.daily, limit: p.maxPrice }) : emptyPreview();
  return {
    id: p.address,
    owner: a?.owner ?? gone?.owner ?? "",
    agent: a?.agent ?? gone?.agent ?? "",
    series: p.series,
    gpu: g.id,
    side: p.side,
    q: s(p.q),
    maxPrice: s(p.maxPrice),
    daily: p.daily,
    reason: a ? approvalReason(a, BigInt(preview.cost), now) : REJECTED_REASON,
    expiresTs: p.expiresTs,
    state: !a ? "rejected" : now >= p.expiresTs ? "expired" : "pending",
    preview,
  };
}

// ---------------------------------------------------------------------------------------------
// Holdings (needs the owner's token balances from RPC)

export function holdingsView(st: LiveState, owner: string, balances: Map<string, bigint>, lamports: bigint, now: number): HoldingsResponse {
  const cfg = st.snap.config;
  const series: HoldingsResponse["series"] = [];
  for (const se of sortedSeries(st)) {
    const lb = balances.get(se.longMint) ?? 0n;
    const sb = balances.get(se.shortMint) ?? 0n;
    if (lb === 0n && sb === 0n) continue;
    const g = st.gpuOfSeries(se);
    if (!g) continue;
    const { math: m } = syncedSeries(st, se, now);
    let vl: bigint;
    let vs: bigint;
    if (m.k >= m.n) {
      vl = settleValue(m, "long", 1_000_000n);
      vs = settleValue(m, "short", 1_000_000n);
    } else {
      const fairL = fairValue(m, latestX(st, se, m));
      vl = st.book(se, "long")?.decoded.book.bestBid ?? fairL;
      vs = st.book(se, "short")?.decoded.book.bestBid ?? se.cap - fairL;
    }
    series.push({ series: se.address, gpu: g.id, month: se.month, longBalance: s(lb), shortBalance: s(sb), longValue: s((lb * vl) / 1_000_000n), shortValue: s((sb * vs) / 1_000_000n) });
  }
  return { owner, tusd: s(cfg ? (balances.get(cfg.usdMint) ?? 0n) : 0n), solLamports: s(lamports), series, forecasts: [] };
}

export const REAL_IDS = REAL_GPUS;
export { isDemoGpu };
