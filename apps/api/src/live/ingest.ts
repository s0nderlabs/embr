// Turn one confirmed transaction into SSE events (docs/CONTRACT.md section 6), activity rows and
// history updates. Pure apart from the LiveState it reads and updates, so it is tested with
// recorded transactions.
import { dayLabel, gpuHours, monthLabel, usd } from "@embr/client/src/format";
import type { ActivityItem, ActivityType, GpuId, IntentItem, Side, SseEvent } from "@embr/client/src/types";
import { PUBLIC_EVENT_TYPES } from "@embr/client/src/types";
import { gpuLabel } from "@embr/client/src/registry";
import { absMicro, intentClosedSummary, intentSummary, isOwnPrice, orderClosedSummary, orderPlacedSummary, unstreamSummary } from "../activity-text";
import { EMBR_MARKET } from "@embr/phoenix";
import { hex } from "./chain";
import type { DecodedEvent } from "./events";
import type { OrderAction, SwapFill } from "./fills";
import type { LiveState, StoredEvent } from "./state";

const s = (v: bigint | number) => v.toString();
const U = 1_000_000n;
const FIX_STATUS = ["full", "degraded", "demo", "carried"] as const;
const BAND = ["rule", "stale", "seeded"] as const;
const sideOf = (v: number): Side => (v === 0 ? "long" : "short");

// biome-ignore lint: SSE payload before ts/slot/signature are stamped
type Payload = Record<string, any> & { type: SseEvent["type"] };

export interface TxInput {
  signature: string;
  slot: number;
  ts: number;
  events: DecodedEvent[];
  fills: SwapFill[];
  /** A wallet's own Phoenix limit orders in this transaction (place / cancel / withdraw). */
  orders?: OrderAction[];
}

export interface IngestOptions {
  webBase: string;
  /** Our own signers (keeper, admin...): their order traffic is market making, not History. */
  ourAddresses?: string[];
}

function gpuId(st: LiveState, addr: string): GpuId | null {
  return st.gpuByAddr.get(addr)?.id ?? null;
}

function seriesGpu(st: LiveState, series: string): GpuId | null {
  const se = st.seriesByAddr.get(series);
  return se ? gpuId(st, se.gpuIndex) : null;
}

/** Build the SSE payloads of a transaction (fills first, then program events in log order) and
 *  apply history side effects to the state. Unknown GPUs / series are skipped, never guessed. */
export function txPayloads(st: LiveState, tx: TxInput, o: IngestOptions): Payload[] {
  const out: Payload[] = [];
  const opened = tx.events.filter((e) => e.name === "PositionOpened");
  // user swaps (trader is a wallet, not the program's exec PDA)
  for (const f of tx.fills) {
    const ref = st.marketIndex.get(f.market);
    if (!ref) continue;
    st.addTrade(f.market, { ts: tx.ts, price: s(f.price), size: s(f.size), takerSide: f.takerSide, signature: tx.signature });
    if (f.trader === st.execPda) continue; // intents and agents: their program events speak
    const pos = opened.find((e) => e.data.series === ref.series && e.data.owner === f.trader);
    const p: Payload = {
      type: f.takerSide === "buy" ? "bought" : "sold",
      series: ref.series,
      side: ref.side,
      owner: f.trader,
      q: s(f.size),
      price: s(f.price),
      daily: !!pos,
      venue: "phoenix",
    };
    if (f.takerSide === "buy") p.cost = s(f.quote);
    else p.proceeds = s(f.quote);
    if (pos) p.position = pos.data.position;
    out.push(p);
    st.addWallet(f.trader);
  }
  // a wallet's own limit orders (Pro): what traded at once, what rests, what came back. Our own
  // signers (keeper, admin, faucet, posters) are market making, not History.
  const ours = new Set([
    ...(o.ourAddresses ?? []),
    ...(st.snap.config ? [st.snap.config.admin, ...st.snap.config.faucetOperators] : []),
    ...st.snap.gpus.flatMap((g) => g.posters),
  ]);
  for (const a of tx.orders ?? []) {
    const ref = st.marketIndex.get(a.market);
    if (!ref || a.trader === st.execPda || ours.has(a.trader)) continue;
    const base = { series: ref.series, side: ref.side, owner: a.trader };
    if (a.placed) {
      // the market's own sizes, else embr's market convention (every embr market uses it)
      const h = st.books.get(a.market)?.decoded.header;
      const tick = h?.tickSizeInQuoteAtomsPerBaseUnit ?? EMBR_MARKET.tickSizeInQuoteLotsPerBaseUnit;
      const lot = h?.baseLotSize ?? 1_000_000n / EMBR_MARKET.numBaseLotsPerBaseUnit;
      const price = a.placed.priceInTicks * tick;
      // a buy's take is measured on the wallet; a sell's is not separable from its resting escrow
      const filledNow = a.placed.way === "buy" && a.baseDelta > 0n ? a.baseDelta : 0n;
      out.push({ type: "order_placed", ...base, way: a.placed.way, price: s(price), q: s(a.placed.numBaseLots * lot), filledNow: s(filledNow), usd: s(a.quoteDelta) });
    } else if (a.cancelled) {
      out.push({ type: "order_cancelled", ...base, base: s(a.baseDelta), usd: s(a.quoteDelta) });
    } else if (a.withdrew && (a.baseDelta !== 0n || a.quoteDelta !== 0n)) {
      out.push({ type: "fills_withdrawn", ...base, base: s(a.baseDelta), usd: s(a.quoteDelta) });
    } else continue;
    st.addWallet(a.trader);
  }
  for (const e of tx.events) {
    const d = e.data;
    switch (e.name) {
      case "FixPosted": {
        const g = gpuId(st, d.gpu);
        if (!g) break;
        st.fixSigs.set(`${g}:${d.day}`, tx.signature);
        out.push({ type: "fix_posted", gpu: g, day: d.day, value: s(d.value), status: FIX_STATUS[d.status] ?? "full", n: d.n, fresh: d.fresh, late: (d.flags & 1) !== 0, evidenceHash: hex(d.evidenceHash), writer: (d.flags & 2) !== 0 ? "cre" : "standby" });
        break;
      }
      case "FixCarried": {
        const g = gpuId(st, d.gpu);
        if (!g) break;
        st.fixSigs.set(`${g}:${d.day}`, tx.signature);
        out.push({ type: "fix_carried", gpu: g, day: d.day, value: s(d.value) });
        break;
      }
      case "SeriesListed": {
        const g = gpuId(st, d.gpu);
        if (!g) break;
        out.push({ type: "series_listed", series: d.series, gpu: g, month: d.month, floor: s(d.floor), cap: s(d.cap), bandGrade: BAND[d.bandGrade] ?? "rule" });
        const gs = st.gpuByAddr.get(d.gpu);
        if (gs?.demo) out.push({ type: "demo_rollover", gpu: g, month: d.month, series: d.series });
        break;
      }
      case "MarketsSet":
        out.push({ type: "markets_set", series: d.series, longMarket: d.longMarket, shortMarket: d.shortMarket });
        break;
      case "FixApplied": {
        out.push({ type: "fix_applied", series: d.series, k: d.k, day: d.day, x: s(d.x), forced: d.forced });
        const se = st.seriesByAddr.get(d.series);
        if (se && d.k >= se.n) {
          // final day applied: settle values from the series sum (state is refreshed first)
          const S = se.s;
          const N = BigInt(se.n);
          out.push({ type: "series_settled", series: d.series, s: s(S), longValue: s((U * S) / (N * U)), shortValue: s((U * (N * se.cap - S)) / (N * U)) });
        }
        break;
      }
      case "PairMinted":
      case "PairRedeemed":
        out.push({ type: e.name === "PairMinted" ? "pair_minted" : "pair_redeemed", series: d.series, owner: d.owner, q: s(d.q), amount: s(d.amount) });
        st.addWallet(d.owner);
        break;
      case "PositionOpened": {
        const pos = st.snap.positions.find((p) => p.address === d.position);
        out.push({ type: "position_opened", series: d.series, position: d.position, owner: d.owner, side: sideOf(d.side), q: s(d.q), paidNow: s(d.paidNow), daily: pos ? pos.daily : true });
        st.addWallet(d.owner);
        break;
      }
      case "Claimed":
        out.push({ type: "claimed", series: d.series, position: d.position, payee: d.payee, amount: s(d.amount), owedTotal: s(d.owedTotal) });
        st.counters.claimedTotal = s(BigInt(st.counters.claimedTotal || "0") + BigInt(d.amount));
        break;
      case "Unstreamed":
        out.push({ type: "unstreamed", series: d.series, position: d.position, owner: d.owner, q: s(d.q), repaid: s(d.repaid) });
        break;
      case "SettledTokens":
        out.push({ type: "settled_tokens", series: d.series, owner: d.owner, side: sideOf(d.side), q: s(d.q), amount: s(d.amount) });
        break;
      case "IntentCreated": {
        const g = seriesGpu(st, d.series);
        if (g) {
          const it: IntentItem = {
            address: d.intent, owner: d.owner, series: d.series, gpu: g, nonce: "0", positionNonce: "0", side: sideOf(d.side), q: s(d.q),
            triggerKind: d.triggerKind === 0 ? "above" : "below", triggerValue: s(d.triggerValue), maxPrice: s(d.maxPrice), daily: d.daily,
            expiry: Number(d.expiry), createdDay: d.createdDay, escrow: s(d.escrow), state: "open",
          };
          const acc = st.snap.intents.find((i) => i.address === d.intent);
          if (acc) {
            it.nonce = s(acc.nonce);
            it.positionNonce = s(acc.positionNonce);
          }
          st.intentHistory.set(d.intent, it);
        }
        out.push({ type: "intent_created", intent: d.intent, owner: d.owner, series: d.series });
        st.addWallet(d.owner);
        break;
      }
      case "IntentExecuted": {
        const q = BigInt(d.q);
        out.push({ type: "intent_executed", intent: d.intent, owner: d.owner, series: d.series, price: s(q > 0n ? (BigInt(d.spent) * U) / q : 0n), q: s(q), fixDay: d.fixDay, fixValue: s(d.fixValue), spent: s(d.spent) });
        closeIntent(st, d.intent, "executed", tx.signature);
        st.counters.intentsExecuted += 1;
        break;
      }
      case "IntentCancelled":
      case "IntentExpired":
        out.push({ type: e.name === "IntentCancelled" ? "intent_cancelled" : "intent_expired", intent: d.intent, owner: d.owner, series: d.series });
        closeIntent(st, d.intent, e.name === "IntentCancelled" ? "cancelled" : "expired");
        break;
      case "AllowanceCreated":
      case "AllowanceUpdated": {
        if (e.name === "AllowanceCreated") out.push({ type: "allowance_created", allowance: d.allowance, owner: d.owner, agent: d.agent, budget: s(d.budget) });
        // a pocket made again for the same agent (same PDA) makes its still-running requests approvable again
        if (e.name === "AllowanceCreated")
          for (const h of st.approvalHistory.values())
            if (h.state === "rejected" && h.reason === REJECTED_REASON && h.owner === d.owner && h.agent === d.agent && h.expiresTs > tx.ts) {
              h.state = "pending";
              h.reason = PENDING_REASON;
            }
        // keep a copy: revoke closes the account, the history row is all that remains
        const prev = st.allowanceHistory.get(d.allowance);
        st.allowanceHistory.set(d.allowance, {
          address: d.allowance, owner: d.owner, agent: d.agent, agentLabel: prev?.agentLabel ?? "Agent", budget: s(d.budget), spent: prev?.spent ?? "0",
          escrow: e.name === "AllowanceUpdated" ? s(d.escrow) : s(d.budget), capPerTrade: s(d.capPerTrade), tradesPerDay: d.tradesPerDay, tradesToday: 0,
          dayStartTs: prev?.dayStartTs ?? tx.ts, endTs: Number(d.endTs), revoked: false, createdTs: prev?.createdTs ?? tx.ts, state: "active", pendingApprovals: [],
        });
        st.addWallet(d.owner);
        break;
      }
      case "AllowanceRevoked": {
        out.push({ type: "allowance_revoked", allowance: d.allowance, owner: d.owner, agent: d.agent, refunded: s(d.refund) });
        const prev = st.allowanceHistory.get(d.allowance);
        st.allowanceHistory.set(d.allowance, {
          address: d.allowance, owner: d.owner, agent: d.agent, agentLabel: prev?.agentLabel ?? "Agent", budget: prev?.budget ?? "0", spent: prev?.spent ?? "0", escrow: "0",
          capPerTrade: prev?.capPerTrade ?? "0", tradesPerDay: prev?.tradesPerDay ?? 0, tradesToday: 0, dayStartTs: prev?.dayStartTs ?? tx.ts, endTs: prev?.endTs ?? tx.ts,
          revoked: true, createdTs: prev?.createdTs ?? tx.ts, state: "revoked", pendingApprovals: [],
        });
        // its waiting requests cannot run while the pocket is gone (approve_trade needs it): rejected,
        // so a later close_approval does not turn them into "expired". One that had already run out stays
        // pending here and becomes "expired" when closed.
        for (const h of st.approvalHistory.values())
          if (h.state === "pending" && h.owner === d.owner && h.agent === d.agent && h.expiresTs > tx.ts) {
            h.state = "rejected";
            h.reason = REJECTED_REASON;
          }
        break;
      }
      case "AgentTrade": {
        const q = BigInt(d.q);
        const p: Payload = { type: "agent_trade", allowance: d.allowance, owner: d.owner, agent: d.agent, series: d.series, side: sideOf(d.side), q: s(q), price: s(q > 0n ? (BigInt(d.spent) * U) / q : 0n), cost: s(d.spent), daily: d.daily };
        if (d.daily && d.position !== "11111111111111111111111111111111") p.position = d.position;
        out.push(p);
        st.counters.agentTrades += 1;
        break;
      }
      case "ApprovalRequested":
        {
          const g = seriesGpu(st, d.series);
          if (g)
            st.approvalHistory.set(d.approval, {
              id: d.approval, owner: d.owner, agent: d.agent, series: d.series, gpu: g, side: sideOf(d.side), q: s(d.q), maxPrice: s(d.maxPrice), daily: d.daily,
              reason: PENDING_REASON, expiresTs: Number(d.expiresTs), state: "pending", preview: emptyPreview(),
            });
        }
        out.push({
          type: "agent_approval_needed", approval: d.approval, allowance: d.allowance, owner: d.owner, agent: d.agent, series: d.series, side: sideOf(d.side), q: s(d.q),
          maxPrice: s(d.maxPrice), reason: "Above the agent's limits: needs your approval.", expiresTs: Number(d.expiresTs), approveUrl: `${o.webBase}/approve/${d.approval}`,
        });
        break;
      case "ApprovalExecuted": {
        out.push({ type: "approval_executed", approval: d.approval, allowance: d.allowance, owner: d.owner, cost: s(d.spent) });
        const g = seriesGpu(st, d.series);
        const prev = st.approvalHistory.get(d.approval);
        if (g) {
          st.approvalHistory.set(d.approval, {
            id: d.approval, owner: d.owner, agent: prev?.agent ?? "", series: d.series, gpu: g, side: sideOf(d.side), q: s(d.q), maxPrice: prev?.maxPrice ?? "0", daily: d.daily,
            reason: prev && prev.reason !== REJECTED_REASON ? prev.reason : "Approved by the owner.", expiresTs: prev?.expiresTs ?? tx.ts, state: "executed",
            preview: prev?.preview ?? emptyPreview(),
          });
        }
        st.counters.agentTrades += 1;
        break;
      }
      case "ApprovalClosed": {
        const h = st.approvalHistory.get(d.approval);
        if (h && h.state === "pending") h.state = "expired";
        break;
      }
      case "FaucetDripped":
        out.push({ type: "faucet_dripped", wallet: d.recipient, tusd: s(d.amount), sol: s(d.lamports) });
        st.addWallet(d.recipient);
        break;
      default:
        // PositionClosed, CreReportReceived, FaucetParamsSet:
        // state changes only (the refresh picks them up), no SSE type in the contract
        break;
    }
  }
  return out;
}

export const PENDING_REASON = "Above the agent's limits: needs your approval.";
export const REJECTED_REASON = "The agent was disconnected, so this request cannot go ahead.";

export function emptyPreview() {
  return { ok: true, venue: "phoenix" as const, avgPrice: "0", worstPrice: "0", bestPrice: "0", slippageBps: 0, feeUsd: "0", maxFillable: "0", cost: "0", maxLoss: "0", bestCase: "0", worstCase: "0", dailyPayEstimate: "0", paidNow: "0", rentLamports: "0", networkFeeLamports: "0" };
}

function closeIntent(st: LiveState, address: string, state: IntentItem["state"], signature?: string): void {
  const it = st.intentHistory.get(address);
  if (!it) return;
  it.state = state;
  if (signature) it.executedSignature = signature;
}

/** Stamp payloads into ring entries with ids "slot:signature:n". */
export function stamp(tx: Pick<TxInput, "signature" | "slot" | "ts">, payloads: Payload[]): StoredEvent[] {
  return payloads.map((p, n) => ({ id: `${tx.slot}:${tx.signature}:${n}`, ev: { ...p, ts: tx.ts, slot: tx.slot, signature: tx.signature } }));
}

/** Same rule as the mock: public events reach everyone; others only their owner/payee/wallet/agent. */
export function visible(ev: SseEvent, wallet?: string): boolean {
  if (!wallet) return true;
  if (PUBLIC_EVENT_TYPES.includes(ev.type)) return true;
  const e = ev as unknown as Record<string, unknown>;
  return ["owner", "payee", "wallet", "agent"].some((k) => e[k] === wallet);
}

// ---------------------------------------------------------------------------------------------
// Activity rows (same summaries as the mock, from the live state)

const ACTIVITY_TYPES = new Set<string>([
  "fix_posted", "fix_carried", "series_listed", "series_settled", "bought", "sold", "position_opened", "claimed", "unstreamed", "pair_minted", "pair_redeemed",
  "settled_tokens", "order_placed", "order_cancelled", "fills_withdrawn", "intent_created", "intent_executed", "intent_cancelled", "intent_expired", "faucet_dripped", "allowance_created", "allowance_revoked",
  "agent_trade", "agent_refused", "agent_approval_needed", "approval_executed", "forecast_bet", "forecast_settled",
]);

export function activityOf(st: LiveState, entry: StoredEvent): { item: ActivityItem; who: string[] } | null {
  const ev = entry.ev as SseEvent & Record<string, unknown>;
  if (!ACTIVITY_TYPES.has(ev.type)) return null;
  const e = ev as unknown as Record<string, string>;
  const se = typeof e.series === "string" ? st.seriesByAddr.get(e.series) : undefined;
  const g = se ? st.gpuByAddr.get(se.gpuIndex) : undefined;
  const label = se && g ? `${gpuLabel(g.id)} ${monthLabel(se.month, true)}` : "a month";
  const L = (x: string) => (x === "long" ? "Long" : "Short");
  let actor: string | null = e.owner ?? e.payee ?? e.wallet ?? e.agent ?? null;
  let actorLabel: string | null = null;
  let summary = "";
  let amount: string | undefined;
  switch (ev.type) {
    case "fix_posted":
      summary = `${gpuLabel(ev.gpu as GpuId)} price for ${dayLabel(ev.day, false)}: ${usd(ev.value)} per GPU-hour`;
      actor = null;
      actorLabel = ev.writer === "cre" ? "Chainlink CRE" : "embr standby keeper";
      amount = ev.value;
      break;
    case "fix_carried":
      summary = `${gpuLabel(ev.gpu as GpuId)} price carried for ${dayLabel(ev.day, false)}: ${usd(ev.value)}`;
      actor = null;
      actorLabel = "embr keeper";
      break;
    case "series_listed":
      summary = `${label} listed: floor ${usd(ev.floor)}, cap ${usd(ev.cap)}`;
      actor = null;
      actorLabel = "embr keeper";
      break;
    case "series_settled":
      summary = `${label} month complete: Long pays ${usd(ev.longValue)}, Short pays ${usd(ev.shortValue)} per GPU-hour`;
      actor = null;
      break;
    case "bought":
      summary = `Bought ${gpuHours(ev.q)} ${L(ev.side)} of ${label} at ${usd(ev.price)}`;
      amount = ev.cost;
      break;
    case "sold":
      summary = `Sold ${gpuHours(ev.q)} ${L(ev.side)} of ${label} at ${usd(ev.price)}`;
      amount = ev.proceeds;
      break;
    case "position_opened":
      summary = `${ev.side === "long" ? "Locked a cost" : "Locked an income"}: ${gpuHours(ev.q)} of ${label}${ev.daily ? ", paid daily" : ""}`;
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
    case "pair_redeemed":
      summary = `${ev.type === "pair_minted" ? "Minted" : "Redeemed"} ${gpuHours(ev.q)} pairs of ${label}`;
      amount = ev.amount;
      break;
    case "settled_tokens":
      summary = `Settled ${gpuHours(ev.q)} ${L(ev.side)} of ${label}`;
      amount = ev.amount;
      break;
    case "order_placed": {
      const now = ev.way === "buy"
        ? { filled: gpuHours(ev.filledNow), filledAtoms: BigInt(ev.filledNow), qAtoms: BigInt(ev.q) }
        : { usdIn: BigInt(ev.usd) > 0n ? usd(ev.usd) : null };
      summary = orderPlacedSummary(ev.way as "buy" | "sell", L(ev.side), gpuHours(ev.q), usd(ev.price), label, now);
      amount = absMicro(ev.usd);
      break;
    }
    case "order_cancelled":
    case "fills_withdrawn": {
      summary = orderClosedSummary(ev.type, label, BigInt(ev.usd) > 0n ? usd(ev.usd) : null, BigInt(ev.base) > 0n ? `${gpuHours(ev.base)} ${L(ev.side)}` : null);
      amount = BigInt(ev.usd) > 0n ? ev.usd : undefined;
      break;
    }
    case "intent_created": {
      const it = st.intentHistory.get(ev.intent);
      summary = it ? intentSummary(it, gpuHours(it.q), label, se?.cap, usd) : 'Set an "If..."';
      amount = it?.escrow;
      break;
    }
    case "intent_executed": {
      const it = st.intentHistory.get(ev.intent);
      summary = intentClosedSummary("executed", it ? isOwnPrice(it) : false, label, usd,
        { hours: gpuHours(ev.q), side: it?.side ?? "long", price: it ? ev.price : undefined, daily: it?.daily ?? false, cap: se?.cap });
      amount = ev.spent;
      break;
    }
    case "intent_cancelled":
    case "intent_expired": {
      const it = st.intentHistory.get(ev.intent);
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
      summary = `Agent bought ${gpuHours(ev.q)} ${L(ev.side)} of ${label} for ${usd(ev.cost)}`;
      amount = ev.cost;
      actor = ev.agent;
      actorLabel = "Agent";
      break;
    case "agent_approval_needed":
      summary = `Agent asks to buy ${gpuHours(ev.q)} of ${label}: tap to approve`;
      actor = ev.agent;
      actorLabel = "Agent";
      break;
    case "approval_executed":
      summary = `Approved an agent trade for ${usd(ev.cost)}`;
      amount = ev.cost;
      actor = ev.owner;
      break;
    default:
      return null;
  }
  const item: ActivityItem = { id: `act:${entry.id}`, type: ev.type as ActivityType, ts: ev.ts, signature: ev.signature, actor, actorLabel, summary };
  if (amount !== undefined) item.amount = amount;
  if (se && g) {
    item.series = se.address;
    item.gpu = g.id;
  } else if (typeof e.gpu === "string") item.gpu = e.gpu as GpuId;
  const who = PUBLIC_EVENT_TYPES.includes(ev.type) ? [] : (["owner", "payee", "wallet", "agent"].map((k) => e[k]).filter((x) => typeof x === "string") as string[]);
  return { item, who };
}
