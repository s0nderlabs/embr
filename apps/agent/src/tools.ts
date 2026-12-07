// The five agent tools as plain functions over injected sources (embr API + Solana RPC), so they run
// the same against devnet and against recorded devnet accounts in tests. Every result is plain JSON:
// prices in dollars as exact decimal strings plus the raw micro-dollar integers, token amounts in
// GPU-hours. No result promises a return: worst / best cases are hard bounds from the program math,
// not forecasts.
import type { EmbrApi } from "@embr/client/src/api";
import { EmbrApiError } from "@embr/client/src/api";
import {
  decodeAgentAllowance,
  decodeApproval,
  EmbrTxError,
  fetchRawMany,
  type EmbrRpc,
} from "@embr/client/src/decode";
import { U, type Side } from "@embr/client/src/math";
import { allowancePda, approvalPda, positionPda, randomNonce } from "@embr/client/src/pda";
import { loadTradeContext, tradePreview, type LoadedTradeContext } from "@embr/client/src/previews";
import { limitFromBook } from "@embr/client/src/actions";
import type { GpuId, HistoryPoint, PositionItem, SeriesItem, TradePreview } from "@embr/client/src/types";
import {
  agentTradeNonce,
  approvalExpiry,
  approvalNonce,
  ceilTick,
  checkTradeAmount,
  checkTradeTerms,
  costOf,
  decide,
  nonceOrigin,
  tradesTodayAt,
  type PocketState,
} from "./rules";
import { isBase58Address } from "./keys";

export const GPU_IDS = ["H100", "H200", "B200", "dH100"] as const;
export const WEB_POCKET_PAGE = "/agent";

// ---------------------------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------------------------

/** Exact decimal dollars from micro-dollars, at least 2 decimals ("3.88", "3.874838", "-1.5"). */
export function dollars(micro: bigint | string | number): string {
  const v = BigInt(micro);
  const neg = v < 0n;
  const a = neg ? -v : v;
  let frac = (a % U).toString().padStart(6, "0").replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return `${neg ? "-" : ""}${a / U}.${frac}`;
}

/** Bounds shown to the cent so they stay bounds: a worst case rounds DOWN (never shown smaller), a
 *  best case rounds UP (never shown below the program's maximum). */
export function centsDown(micro: bigint | string | number): string {
  const v = BigInt(micro);
  return dollars(v >= 0n ? (v / 10_000n) * 10_000n : -((-v + 9_999n) / 10_000n) * 10_000n);
}
export function centsUp(micro: bigint | string | number): string {
  const v = BigInt(micro);
  return dollars(v >= 0n ? ((v + 9_999n) / 10_000n) * 10_000n : -((-v / 10_000n) * 10_000n));
}

/** Exact GPU-hours (tokens) from base units ("1", "0.25"). */
export function gpuHours(units: bigint | string | number): string {
  const v = BigInt(units);
  const frac = (v % U).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${v / U}.${frac}` : `${v / U}`;
}

/** Parse a non-negative decimal with at most 6 decimals into micro units. Null when invalid. */
export function parseMicro(input: string | number): bigint | null {
  const s = typeof input === "number" ? (Number.isFinite(input) ? input.toString() : "") : input.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,6})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  return BigInt(w!) * U + BigInt(f.padEnd(6, "0"));
}

const iso = (ts: number | bigint) => new Date(Number(ts) * 1000).toISOString().replace(".000Z", "Z");

// ---------------------------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------------------------

export interface ToolContext {
  api: EmbrApi;
  rpc: EmbrRpc;
  owner: string;
  agent: string;
  webBase: string;
  now: () => number;
  slippageBps: number;
  approvalTtlSecs: number;
  /** Sends agent_trade / request_approval. Absent = read-only server (trade refuses). */
  executor?: TradeExecutor;
}

export interface ToolError {
  ok: false;
  error: string;
  message: string;
  [k: string]: unknown;
}
const fail = (error: string, message: string, extra: Record<string, unknown> = {}): ToolError => ({ ok: false, error, message, ...extra });

function apiFail(e: unknown, what: string): ToolError {
  if (e instanceof EmbrApiError) return fail(e.code, `${what}: ${e.message}`);
  return fail("Unavailable", `${what}: the embr API could not be reached (${e instanceof Error ? e.message : String(e)})`);
}

// ---------------------------------------------------------------------------------------------
// get_price
// ---------------------------------------------------------------------------------------------

export function historySummary(points: HistoryPoint[], days = 30) {
  const pts = [...points].sort((a, b) => a.day - b.day).slice(-days);
  if (pts.length === 0) return null;
  const vals = pts.map((p) => BigInt(p.value));
  const min = vals.reduce((a, b) => (b < a ? b : a));
  const max = vals.reduce((a, b) => (b > a ? b : a));
  const sum = vals.reduce((a, b) => a + b, 0n);
  const first = vals[0]!;
  const last = vals[vals.length - 1]!;
  const change = last - first;
  // change in basis points of the first value, as a 2-decimal percent string
  const bps = first > 0n ? (change * 10_000n) / first : 0n;
  const pct = `${bps < 0n ? "-" : ""}${(bps < 0n ? -bps : bps) / 100n}.${((bps < 0n ? -bps : bps) % 100n).toString().padStart(2, "0")}`;
  return {
    days: pts.length,
    from: pts[0]!.date,
    to: pts[pts.length - 1]!.date,
    first_usd: dollars(first),
    last_usd: dollars(last),
    min_usd: dollars(min),
    max_usd: dollars(max),
    mean_usd: dollars(sum / BigInt(pts.length)),
    change_usd: dollars(change),
    change_pct: pct,
    seeded_days: pts.filter((p) => p.seeded).length,
    last_7: pts.slice(-7).map((p) => ({ date: p.date, price_usd: dollars(p.value), status: p.status, seeded: p.seeded })),
  };
}

export async function getPrice(ctx: ToolContext, gpu: GpuId) {
  const [today, hist] = await Promise.allSettled([ctx.api.indexToday(gpu), ctx.api.indexHistory(gpu)]);
  if (hist.status === "rejected" && today.status === "rejected") return apiFail(today.reason, `price of ${gpu}`);
  let todayOut: Record<string, unknown> | null = null;
  let note: string | undefined;
  if (today.status === "fulfilled") {
    const t = today.value;
    todayOut = {
      date: t.date,
      price_usd: dollars(t.value),
      price_micro: t.value,
      previous_usd: t.prevValue === null ? null : dollars(t.prevValue),
      status: t.status,
      clouds_in_median: t.n,
      clouds_read_fresh: t.fresh,
      late: t.late,
      writer: t.writer === "cre" ? "Chainlink CRE workflow" : "embr standby keeper",
      posted_at: iso(t.postedTs),
      signature: t.signature,
      evidence_url: t.evidenceUrl,
    };
  } else if (today.reason instanceof EmbrApiError && today.reason.code === "NotFound") {
    note = `No daily price has been posted on-chain for ${gpu} yet. The history below is seeded from posted cloud list prices before launch (not on-chain).`;
  } else {
    note = `Today's price could not be read: ${today.reason instanceof Error ? today.reason.message : String(today.reason)}`;
  }
  const h = hist.status === "fulfilled" ? historySummary(hist.value.points) : null;
  const demo = gpu.startsWith("d");
  return {
    ok: true as const,
    gpu,
    demo,
    unit: "US dollars per GPU-hour",
    what: demo
      ? "Demo-clock index: one demo day lasts 600 seconds and replays H100 prices, so a month runs in about 5 hours."
      : "embr's daily price: the median of public on-demand list prices posted by several clouds, written on Solana devnet once a day.",
    today: todayOut,
    ...(note ? { note } : {}),
    next_fix_at: today.status === "fulfilled" ? iso(today.value.nextFixTs) : null,
    history: h,
    caution: "Past prices do not predict future prices.",
  };
}

// ---------------------------------------------------------------------------------------------
// get_markets
// ---------------------------------------------------------------------------------------------

export const SIDE_TEXT = {
  long: "Long: pays the month's average daily price (each day clamped between floor and cap) per GPU-hour. Ends up worth more than you paid only if prices average higher. Renters use it to lock a cost.",
  short: "Short: pays the cap minus that same average. Ends up worth more than you paid only if prices average lower. GPU owners use it to lock an income.",
  risk: "Fully backed: no leverage, no liquidations, the most you can lose is what you pay. A daily position is paid out every day; tokens can be held or sold on the Phoenix book.",
};

function previewOut(p: TradePreview | null) {
  if (!p) return null;
  if (!p.ok) return { ok: false, error: p.error ?? "Unavailable" };
  return {
    ok: true,
    cost_usd: dollars(p.cost),
    avg_price_usd: dollars(p.avgPrice),
    worst_case_usd: centsDown(p.worstCase),
    best_case_usd: centsUp(p.bestCase),
    daily_pay_estimate_usd: dollars(p.dailyPayEstimate),
  };
}

export async function getMarkets(ctx: ToolContext, gpu: GpuId) {
  let list: SeriesItem[];
  try {
    list = await ctx.api.series({ gpu });
  } catch (e) {
    return apiFail(e, `markets of ${gpu}`);
  }
  const open = list.filter((s) => s.status !== "final");
  const markets = await Promise.all(
    open.map(async (s) => {
      const hasBooks = !!s.markets.long && !!s.markets.short;
      const [bl, bs, pl, ps] = hasBooks
        ? await Promise.allSettled([
            ctx.api.book(s.address, "long"),
            ctx.api.book(s.address, "short"),
            ctx.api.preview<TradePreview>({ kind: "trade", series: s.address, side: "long", action: "buy", q: U.toString(), daily: true } as never),
            ctx.api.preview<TradePreview>({ kind: "trade", series: s.address, side: "short", action: "buy", q: U.toString(), daily: true } as never),
          ])
        : [];
      const top = (r: PromiseSettledResult<{ bids: { price: string; size: string }[]; asks: { price: string; size: string }[] }> | undefined) =>
        r?.status === "fulfilled"
          ? {
              best_bid_usd: r.value.bids[0] ? dollars(r.value.bids[0].price) : null,
              best_bid_gpu_hours: r.value.bids[0] ? gpuHours(r.value.bids[0].size) : null,
              best_ask_usd: r.value.asks[0] ? dollars(r.value.asks[0].price) : null,
              best_ask_gpu_hours: r.value.asks[0] ? gpuHours(r.value.asks[0].size) : null,
              // /v1/book serves the top 10 levels only, so this is a lower bound of the real depth
              ask_depth_top10_levels_gpu_hours: gpuHours(r.value.asks.reduce((a, l) => a + BigInt(l.size), 0n)),
            }
          : null;
      const pv = (r: PromiseSettledResult<TradePreview> | undefined) => (r?.status === "fulfilled" ? previewOut(r.value) : null);
      return {
        series: s.address,
        label: s.label,
        month: s.monthLabel,
        status: s.status,
        days_applied: s.k,
        days_in_month: s.n,
        day_length_secs: s.daySecs,
        floor_usd: dollars(s.floor),
        cap_usd: dollars(s.cap),
        long_fair_value_usd: dollars(s.fair),
        long_value_bounds_usd: { low: dollars(s.cone.low), high: dollars(s.cone.high) },
        // the program takes trades on any month that is not final, so an upcoming month (k = 0) trades too;
        // its daily pay starts with the month's first posted day
        tradable: hasBooks,
        book: hasBooks ? { long: top(bl as never), short: top(bs as never) } : null,
        buy_1_gpu_hour_daily: hasBooks ? { long: pv(pl as never), short: pv(ps as never) } : null,
        next_fix_at: iso(s.nextFixTs),
      };
    }),
  );
  return {
    ok: true as const,
    gpu,
    explain: SIDE_TEXT,
    units: "Prices are US dollars per GPU-hour token (tUSD, embr's devnet test dollar). worst/best case = hard bounds of the month's net result for 1 GPU-hour bought now, not forecasts, shown to the cent, worst rounded down and best rounded up, so they stay bounds.",
    markets,
    ...(markets.length === 0 ? { note: `No open month is listed for ${gpu} yet.` } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// my_pocket
// ---------------------------------------------------------------------------------------------

export async function loadPocket(rpc: EmbrRpc, owner: string, agent: string): Promise<{ address: string; state: PocketState & { rentPayer: string } } | null> {
  const addr = allowancePda(owner, agent).address;
  const [raw] = await fetchRawMany(rpc, [addr]);
  if (!raw) return null;
  const a = decodeAgentAllowance(raw.data);
  if (a.owner !== owner || a.agent !== agent) return null;
  return {
    address: addr,
    state: {
      budget: a.budget,
      spent: a.spent,
      escrow: a.escrow,
      capPerTrade: a.capPerTrade,
      tradesPerDay: a.tradesPerDay,
      tradesToday: a.tradesToday,
      dayStartTs: a.dayStartTs,
      endTs: a.endTs,
      rentPayer: a.rentPayer,
    },
  };
}

export function pocketView(address: string, p: PocketState, now: number) {
  const today = tradesTodayAt(p, now);
  const state = now >= Number(p.endTs) ? "ended" : p.escrow === 0n ? "empty" : "active";
  return {
    address,
    state,
    budget_usd: dollars(p.budget),
    spent_usd: dollars(p.spent),
    left_usd: dollars(p.escrow),
    cap_per_trade_usd: dollars(p.capPerTrade),
    trades_per_day: p.tradesPerDay,
    trades_today: today,
    trades_left_today: Math.max(0, p.tradesPerDay - today),
    day_resets_at: iso(Number(p.dayStartTs) + 86_400 > now ? Number(p.dayStartTs) + 86_400 : now - (now % 86_400) + 86_400),
    ends_at: iso(p.endTs),
  };
}

export async function myPocket(ctx: ToolContext) {
  const now = ctx.now();
  let pocket;
  try {
    pocket = await loadPocket(ctx.rpc, ctx.owner, ctx.agent);
  } catch (e) {
    return fail("RpcUnavailable", `could not read the pocket: ${e instanceof Error ? e.message : String(e)}`);
  }
  const base = { owner: ctx.owner, agent: ctx.agent };
  if (!pocket) {
    return {
      ok: true as const,
      ...base,
      pocket: null,
      message: `This agent has no pocket yet. The owner sets one up (budget, cap per trade, trades per day, end date) at ${ctx.webBase}${WEB_POCKET_PAGE}. Until then the agent can read prices and markets but cannot trade.`,
    };
  }
  let pending: { id: string; approve_url: string }[] = [];
  try {
    const items = await ctx.api.agentAllowances(ctx.owner);
    const mine = items.find((a) => a.address === pocket.address);
    pending = (mine?.pendingApprovals ?? []).map((id) => ({ id, approve_url: `${ctx.webBase}/approve/${id}` }));
  } catch {
    /* pending approvals are a nicety; the pocket itself came from the chain */
  }
  return {
    ok: true as const,
    ...base,
    pocket: pocketView(pocket.address, pocket.state, now),
    pending_approvals: pending,
    rules: "Within the cap and the daily count the agent trades on its own; above them it asks the owner, who approves in the web app. Bought tokens and daily positions always go to the owner's wallet. The program enforces every limit on-chain.",
  };
}

// ---------------------------------------------------------------------------------------------
// list_positions
// ---------------------------------------------------------------------------------------------

export function positionOut(p: PositionItem) {
  let origin: string;
  try {
    origin = nonceOrigin(BigInt(p.nonce));
  } catch {
    origin = "unknown";
  }
  return {
    position: p.address,
    series: p.series,
    gpu: p.gpu,
    side: p.side,
    gpu_hours: gpuHours(p.q),
    paid_out_usd: dollars(p.paid),
    owed_so_far_usd: dollars(p.owed),
    claimable_usd: dollars(p.claimable),
    daily: p.daily,
    closed: p.closed,
    opened_by: origin === "agent" ? "an agent" : origin === "approval" ? "an approved agent trade" : "the owner",
    next_pay_at: p.nextPayTs === null ? null : iso(p.nextPayTs),
  };
}

export async function listPositions(ctx: ToolContext) {
  const [pos, hold] = await Promise.allSettled([ctx.api.positions(ctx.owner), ctx.api.holdings(ctx.owner)]);
  if (pos.status === "rejected") return apiFail(pos.reason, "positions");
  const open = pos.value.filter((p) => !p.closed);
  const tokens =
    hold.status === "fulfilled"
      ? hold.value.series
          .filter((s) => BigInt(s.longBalance) > 0n || BigInt(s.shortBalance) > 0n)
          .map((s) => ({
            series: s.series,
            gpu: s.gpu,
            long_gpu_hours: gpuHours(s.longBalance),
            short_gpu_hours: gpuHours(s.shortBalance),
            long_value_usd: dollars(s.longValue),
            short_value_usd: dollars(s.shortValue),
          }))
      : null;
  return {
    ok: true as const,
    owner: ctx.owner,
    open_positions: open.map(positionOut),
    closed_positions: pos.value.length - open.length,
    tokens_held: tokens,
    tusd_balance_usd: hold.status === "fulfilled" ? dollars(hold.value.tusd) : null,
    note: "Everything here belongs to the owner's wallet (the agent never holds funds). Values are at the last posted price; they change as daily prices are applied.",
  };
}

// ---------------------------------------------------------------------------------------------
// trade
// ---------------------------------------------------------------------------------------------

export interface TradeInput {
  series: string;
  side: Side;
  /** GPU-hours (tokens), decimal, multiple of 0.01. */
  q: string | number;
  /** Most to pay per GPU-hour, dollars, multiple of 0.01. Default: walked book price + slippage. */
  max_price?: string | number;
  /** true = open a daily position paid every day; false = deliver tokens to the owner. */
  daily: boolean;
}

export interface ExecTrade {
  kind: "trade";
  owner: string;
  agent: string;
  allowance: string;
  ctx: LoadedTradeContext;
  side: Side;
  q: bigint;
  maxPrice: bigint;
  daily: boolean;
  nonce: bigint;
}
export interface ExecApproval {
  kind: "approval";
  owner: string;
  agent: string;
  allowance: string;
  series: string;
  side: Side;
  q: bigint;
  maxPrice: bigint;
  daily: boolean;
  nonce: bigint;
  expiresTs: number;
}
export interface TradeExecutor {
  send(x: ExecTrade | ExecApproval): Promise<{ signature: string }>;
}

const POCKET_ENDED = "the owner's pocket for this agent has ended";

/** A per-agent queue so two trade calls of one agent never race each other's checks. */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, f: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const run = prev.then(f, f);
  queues.set(key, run.catch(() => undefined));
  return run;
}

export function trade(ctx: ToolContext, input: TradeInput) {
  return serial(ctx.agent, () => tradeInner(ctx, input));
}

async function tradeInner(ctx: ToolContext, input: TradeInput) {
  if (!isBase58Address(input.series)) return fail("BadRequest", "series must be a series address from get_markets");
  const q = parseMicro(input.q);
  if (q === null) return fail("BadRequest", "q must be a number of GPU-hours like 1 or 0.25");
  // side and amount first, before any RPC (a q of 0 or above the limit gets its own error)
  const badAmount = checkTradeAmount(input.side, q);
  if (badAmount === "NotTradeLot") return fail(badAmount, "q must be a multiple of 0.01 GPU-hour");
  if (badAmount) return fail(badAmount, `trade terms refused: ${badAmount}`);
  let maxPrice: bigint | null = null;
  if (input.max_price !== undefined && input.max_price !== null && input.max_price !== "") {
    maxPrice = parseMicro(input.max_price);
    if (maxPrice === null) return fail("BadRequest", "max_price must be dollars per GPU-hour like 4.25");
  }
  if (!ctx.executor) return fail("NotLive", "this agent server is read-only right now; trading is switched off");

  const now = ctx.now();
  let pocket;
  try {
    pocket = await loadPocket(ctx.rpc, ctx.owner, ctx.agent);
  } catch (e) {
    return fail("RpcUnavailable", `could not read the pocket: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!pocket) return fail("NoPocket", `no pocket for this agent yet: the owner creates one at ${ctx.webBase}${WEB_POCKET_PAGE}`);
  if (now >= Number(pocket.state.endTs)) {
    // same rule as decide(), checked before the series and book are loaded
    return fail("AllowanceExpired", POCKET_ENDED, { pocket: pocketView(pocket.address, pocket.state, now) });
  }

  let tc: LoadedTradeContext;
  try {
    tc = await loadTradeContext(ctx.rpc, input.series, { owner: ctx.owner, now });
  } catch (e) {
    return fail("BadRequest", `series ${input.series} could not be loaded: ${e instanceof Error ? e.message : String(e)}`);
  }
  const book = input.side === "long" ? tc.long : tc.short;
  if (!book) return fail("BadMarket", `the ${input.side} market of this series is not open yet`);
  if (maxPrice === null) {
    try {
      maxPrice = ceilTick(limitFromBook(book, "buy", q, ctx.slippageBps));
    } catch (e) {
      const code = e instanceof EmbrTxError ? e.code : "NotEnoughLiquidity";
      return fail(code, `the ${input.side} book cannot fill ${gpuHours(q)} GPU-hours right now`);
    }
  }
  const bad = checkTradeTerms(input.side, q, maxPrice);
  if (bad) return fail(bad, bad === "ValueOffTick" ? "max_price must be a multiple of $0.01" : `trade terms refused: ${bad}`);

  const monthFinal = tc.series.k >= tc.series.n;
  const d = decide(pocket.state, now, costOf(maxPrice, q), monthFinal);
  const preview = tradePreview(tc, { side: input.side, action: "buy", q, daily: input.daily, limit: maxPrice });
  const terms = {
    series: input.series,
    side: input.side,
    gpu_hours: gpuHours(q),
    max_price_usd: dollars(maxPrice),
    most_it_can_cost_usd: dollars(d.cost),
    daily: input.daily,
  };
  const pv = {
    expected_cost_usd: preview.ok ? dollars(preview.cost) : null,
    worst_case_usd: preview.ok ? centsDown(preview.worstCase) : null,
    best_case_usd: preview.ok ? centsUp(preview.bestCase) : null,
    fills_now: preview.ok,
  };
  const pocketNow = pocketView(pocket.address, pocket.state, now);

  if (d.kind === "refuse") {
    const why = {
      AllowanceExpired: POCKET_ENDED, // not reached here (checked above), kept for exhaustiveness
      EscrowShort: `this trade could cost up to $${dollars(d.cost)} but only $${pocketNow.left_usd} is left in the pocket`,
      MonthFinal: "this month is over (all days applied); trade a later month",
    }[d.reason];
    return fail(d.reason, why, { terms, pocket: pocketNow });
  }

  if (d.kind === "approval") {
    const nonce = approvalNonce(randomNonce());
    const expiresTs = approvalExpiry(now, ctx.approvalTtlSecs, pocket.state.endTs);
    const id = approvalPda(pocket.address, nonce).address;
    try {
      const r = await ctx.executor.send({
        kind: "approval", owner: ctx.owner, agent: ctx.agent, allowance: pocket.address, series: input.series,
        side: input.side, q, maxPrice, daily: input.daily, nonce, expiresTs,
      });
      const reason =
        d.reason === "CapExceeded"
          ? `could cost up to $${dollars(d.cost)}, above the $${pocketNow.cap_per_trade_usd} per-trade cap`
          : `the agent already used today's ${pocketNow.trades_per_day} trade(s)`;
      return {
        ok: true as const,
        executed: false,
        needs_approval: true,
        reason_code: d.reason,
        reason: `This trade ${reason}, so the owner must approve it.`,
        approval_id: id,
        approve_url: `${ctx.webBase}/approve/${id}`,
        expires_at: iso(expiresTs),
        signature: r.signature,
        terms,
        preview: pv,
        message: "Nothing was bought yet. Share the approve link with the owner; if they approve before it expires, the trade runs at no more than max_price.",
      };
    } catch (e) {
      return txFail(e, terms);
    }
  }

  // within the caps: the agent trades on its own
  if (!preview.ok) {
    return fail(preview.error ?? "NotEnoughLiquidity", `not sent: the ${input.side} book cannot fill ${gpuHours(q)} GPU-hours at or under $${dollars(maxPrice)} right now`, {
      terms,
      can_fill_now_gpu_hours: gpuHours(preview.maxFillable),
    });
  }
  const nonce = agentTradeNonce(randomNonce());
  try {
    const r = await ctx.executor.send({
      kind: "trade", owner: ctx.owner, agent: ctx.agent, allowance: pocket.address, ctx: tc,
      side: input.side, q, maxPrice, daily: input.daily, nonce,
    });
    let spent: string | null = null;
    let after = pocketNow;
    try {
      const p2 = await loadPocket(ctx.rpc, ctx.owner, ctx.agent);
      if (p2) {
        spent = dollars(p2.state.spent - pocket.state.spent);
        after = pocketView(p2.address, p2.state, ctx.now());
      }
    } catch {
      /* the trade landed; the read-back is best effort */
    }
    return {
      ok: true as const,
      executed: true,
      signature: r.signature,
      explorer: `https://explorer.solana.com/tx/${r.signature}?cluster=devnet`,
      spent_usd: spent,
      delivered_to: ctx.owner,
      delivered_as: input.daily ? "a daily position (paid out every day)" : "tokens in the owner's wallet",
      position: input.daily ? positionPda(input.series, ctx.owner, nonce).address : null,
      terms,
      preview: pv,
      pocket_after: after,
    };
  } catch (e) {
    return txFail(e, terms);
  }
}

function txFail(e: unknown, terms: Record<string, unknown>): ToolError {
  if (e instanceof EmbrTxError) {
    const msg =
      e.code === "NotImplemented"
        ? "the deployed embr program does not have agent trading switched on yet (devnet upgrade pending); nothing was spent"
        : e.message;
    return fail(e.code, msg, { terms, ...(e.signature ? { signature: e.signature } : {}) });
  }
  return fail("Internal", e instanceof Error ? e.message : String(e), { terms });
}

/** Read an Approval (for scripts and tests). */
export async function readApproval(rpc: EmbrRpc, id: string) {
  const [raw] = await fetchRawMany(rpc, [id]);
  return raw ? decodeApproval(raw.data) : null;
}
