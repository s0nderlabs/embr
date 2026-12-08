// The live API's in-memory index: program accounts (refreshed every 30-60 s and after every
// relayed transaction), decoded Phoenix books, captured fills, event-derived history (intents,
// allowances, approvals that no longer exist on-chain), the fix history (the on-chain ring keeps
// only 96 days; a demo day is 10 minutes, so the ring wraps in 16 hours) and counters.
// Everything that cannot be re-read from chain is persisted to EMBR_STATE_DIR.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActivityItem, AllowanceItem, ApprovalItem, GpuId, IntentItem, RealGpuId, Side, TradeItem } from "@embr/client/src/types";
import { type DecodedMarket, decodeMarket, findProgramAddress, getSeatManagerAddress } from "@embr/phoenix";
import { type GpuState, type ProgramSnapshot, type RingFix, type SeriesState, decodeProgramAccounts, emptySnapshot } from "./chain";
import type { Rpc } from "./rpc";

export interface BookState {
  market: string;
  series: string;
  side: Side;
  decoded: DecodedMarket;
  /** Unix seconds when the account last changed (or was first seen). */
  updatedTs: number;
  /** Unix seconds of the last decode (expired orders are dropped at decode time). */
  decodedTs: number;
  dataKey: string;
  /** Raw market account (for per-wallet order reads). */
  data: Uint8Array;
  /** Authority is the Phoenix Seat Manager: anyone can claim a seat and post limit orders. */
  open: boolean;
}

export interface SeedPoint {
  day: number;
  value: bigint;
  status: "full" | "degraded" | "demo";
  clouds: Record<string, string | null>;
}
export interface SeedFile {
  points: SeedPoint[];
  gaps: { from: number; to: number }[];
  until: number | null;
}

export interface ActivityEntry {
  item: ActivityItem;
  who: string[];
}

export interface StoredEvent {
  id: string;
  // biome-ignore lint: SseEvent union, stored as JSON
  ev: any;
}

export interface Counters {
  intentsExecuted: number;
  agentTrades: number;
  claimedTotal: string;
  wallets: string[];
}

export interface Persisted {
  v: 1;
  ring: StoredEvent[];
  activity: ActivityEntry[];
  trades: Record<string, TradeItem[]>;
  intentHistory: Record<string, IntentItem>;
  allowanceHistory: Record<string, AllowanceItem>;
  approvalHistory: Record<string, ApprovalItem>;
  /** gpu id -> day -> fix (JSON with bigint as string). */
  fixes: Record<string, Record<string, Omit<RingFix, "value"> & { value: string }>>;
  fixSigs: Record<string, string>;
  counters: Counters;
  /** Last processed signature per address (program id and each market) for gap backfill. */
  cursors: Record<string, string>;
  processed: string[];
}

export interface LiveStateOptions {
  programId: string;
  rpc?: Rpc;
  stateDir?: string | null;
  seeds?: Partial<Record<RealGpuId, SeedFile>>;
  now?: () => number;
}

const ACTIVITY_MAX = 2000;
const TRADES_MAX = 200;
const PROCESSED_MAX = 5000;

export class LiveState {
  readonly programId: string;
  readonly execPda: string;
  rpc?: Rpc;
  /** The cluster's rent-exempt minimums once read (POST /v1/preview loads them); previews and
   *  approval views fall back to the classic formula until then. */
  rent?: import("@embr/client/src/previews").RentTable;
  snap: ProgramSnapshot = emptySnapshot();
  gpuByAddr = new Map<string, GpuState>();
  gpuById = new Map<GpuId, GpuState>();
  seriesByAddr = new Map<string, SeriesState>();
  /** market address -> book */
  books = new Map<string, BookState>();
  marketIndex = new Map<string, { series: string; side: Side }>();
  trades = new Map<string, TradeItem[]>();
  intentHistory = new Map<string, IntentItem>();
  allowanceHistory = new Map<string, AllowanceItem>();
  approvalHistory = new Map<string, ApprovalItem>();
  fixes = new Map<GpuId, Map<number, RingFix>>();
  /** "gpu:day" -> signature of the transaction that posted or carried it (from FixPosted events). */
  fixSigs = new Map<string, string>();
  activity: ActivityEntry[] = [];
  ring: StoredEvent[] = [];
  counters: Counters = { intentsExecuted: 0, agentTrades: 0, claimedTotal: "0", wallets: [] };
  cursors: Record<string, string> = {};
  processed = new Set<string>();
  seeds: Partial<Record<RealGpuId, SeedFile>>;
  lastRefreshTs = 0;
  lastRefreshError: string | null = null;
  refreshCount = 0;
  slot = 0;
  /** Called with (market, before, after) when a book's best bid or ask changes. */
  onBookChange?: (b: BookState, prev: { bestBid: bigint | null; bestAsk: bigint | null } | null) => void;
  /** Called when a market appears (subscribe) or disappears. */
  onMarketsChanged?: (markets: string[]) => void;
  private readonly nowFn: () => number;
  private readonly stateDir: string | null;
  private inflight: Promise<void> | null = null;
  private again = false;

  constructor(o: LiveStateOptions) {
    this.programId = o.programId;
    this.rpc = o.rpc;
    this.stateDir = o.stateDir ?? null;
    this.seeds = o.seeds ?? {};
    this.nowFn = o.now ?? (() => Math.floor(Date.now() / 1000));
    this.execPda = findProgramAddress(["exec"], o.programId)[0];
  }

  now(): number {
    return this.nowFn();
  }

  // ------------------------------------------------------------------------------------------
  // Snapshot application (used by refresh and by tests with recorded accounts)

  applySnapshot(s: ProgramSnapshot): void {
    this.snap = s;
    this.gpuByAddr = new Map(s.gpus.map((g) => [g.address, g]));
    this.gpuById = new Map(s.gpus.map((g) => [g.id, g]));
    this.seriesByAddr = new Map(s.series.map((x) => [x.address, x]));
    for (const g of s.gpus) this.mergeFixes(g);
    const idx = new Map<string, { series: string; side: Side }>();
    for (const se of s.series) {
      if (se.longMarket) idx.set(se.longMarket, { series: se.address, side: "long" });
      if (se.shortMarket) idx.set(se.shortMarket, { series: se.address, side: "short" });
    }
    const changed = idx.size !== this.marketIndex.size || [...idx.keys()].some((k) => !this.marketIndex.has(k));
    this.marketIndex = idx;
    for (const m of [...this.books.keys()]) if (!idx.has(m)) this.books.delete(m);
    if (changed) this.onMarketsChanged?.([...idx.keys()]);
  }

  /** Keep every day the ring ever showed (the ring overwrites day d with day d + 96). */
  mergeFixes(g: GpuState): void {
    let m = this.fixes.get(g.id);
    if (!m) {
      m = new Map();
      this.fixes.set(g.id, m);
    }
    for (const f of g.ring) {
      if (f.day === 0 && f.postedTs === 0) continue;
      if (f.postedTs === 0 && f.status !== "carried") continue;
      m.set(f.day, f);
    }
  }

  applyMarketAccount(market: string, data: Uint8Array): void {
    const ref = this.marketIndex.get(market);
    if (!ref) return;
    const dataKey = `${data.length}:${hashBytes(data)}`;
    const prev = this.books.get(market);
    const t = this.now();
    // same bytes: re-decode only to drop orders that expired since (Phoenix removes them lazily)
    if (prev && prev.dataKey === dataKey && t - prev.decodedTs < 30) return;
    let decoded: DecodedMarket;
    try {
      decoded = decodeMarket(data, { depth: Number.POSITIVE_INFINITY, unixTimestamp: BigInt(t) });
    } catch {
      return;
    }
    const changed = !prev || prev.dataKey !== dataKey;
    const b: BookState = {
      market, series: ref.series, side: ref.side, decoded, updatedTs: changed ? t : prev.updatedTs, decodedTs: t, dataKey,
      data, open: decoded.header.authority === getSeatManagerAddress(market),
    };
    this.books.set(market, b);
    const before = prev ? { bestBid: prev.decoded.book.bestBid, bestAsk: prev.decoded.book.bestAsk } : null;
    if (!before || before.bestBid !== decoded.book.bestBid || before.bestAsk !== decoded.book.bestAsk) this.onBookChange?.(b, before);
  }

  // ------------------------------------------------------------------------------------------
  // Refresh from chain

  /** Refresh program accounts and Phoenix books. Concurrent callers share one run; a call that
   *  arrives during a run schedules exactly one more run after it (so it sees its own tx). */
  refresh(): Promise<void> {
    if (this.inflight) {
      this.again = true;
      return this.inflight;
    }
    const run = async () => {
      do {
        this.again = false;
        await this.refreshOnce();
      } while (this.again);
    };
    this.inflight = run().finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async refreshOnce(): Promise<void> {
    if (!this.rpc) return;
    try {
      const accounts = await this.rpc.getProgramAccounts(this.programId);
      this.applySnapshot(decodeProgramAccounts(accounts));
      await this.refreshBooks();
      this.lastRefreshTs = this.now();
      this.lastRefreshError = null;
      this.refreshCount += 1;
    } catch (e) {
      this.lastRefreshError = String((e as Error)?.message ?? e);
    }
  }

  async refreshBooks(): Promise<void> {
    if (!this.rpc) return;
    const markets = [...this.marketIndex.keys()];
    if (!markets.length) return;
    const accs = await this.rpc.getMultipleAccounts(markets);
    accs.forEach((a, i) => {
      if (a) this.applyMarketAccount(markets[i]!, a.data);
    });
  }

  // ------------------------------------------------------------------------------------------
  // Lookups

  gpuOfSeries(se: SeriesState): GpuState | undefined {
    return this.gpuByAddr.get(se.gpuIndex);
  }

  book(series: SeriesState, side: Side): BookState | undefined {
    const m = side === "long" ? series.longMarket : series.shortMarket;
    return m ? this.books.get(m) : undefined;
  }

  fixHistory(gpu: GpuId): RingFix[] {
    return [...(this.fixes.get(gpu)?.values() ?? [])].sort((a, b) => a.day - b.day);
  }

  fixSignature(gpu: GpuId, day: number): string | undefined {
    return this.fixSigs.get(`${gpu}:${day}`);
  }

  fixAt(gpu: GpuId, day: number): RingFix | undefined {
    return this.fixes.get(gpu)?.get(day);
  }

  addTrade(market: string, t: TradeItem): void {
    const list = this.trades.get(market) ?? [];
    if (list.some((x) => x.signature === t.signature)) return;
    list.push(t);
    list.sort((a, b) => b.ts - a.ts);
    if (list.length > TRADES_MAX) list.length = TRADES_MAX;
    this.trades.set(market, list);
  }

  addActivity(e: ActivityEntry): void {
    if (this.activity.some((a) => a.item.id === e.item.id)) return;
    this.activity.push(e);
    this.activity.sort((a, b) => b.item.ts - a.item.ts);
    if (this.activity.length > ACTIVITY_MAX) this.activity.length = ACTIVITY_MAX;
  }

  addWallet(w: string | null | undefined): void {
    if (w && !this.counters.wallets.includes(w)) this.counters.wallets.push(w);
  }

  markProcessed(sig: string): void {
    this.processed.add(sig);
    if (this.processed.size > PROCESSED_MAX) {
      const first = this.processed.values().next().value;
      if (first) this.processed.delete(first);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Persistence

  toPersisted(): Persisted {
    const fixes: Persisted["fixes"] = {};
    for (const [g, m] of this.fixes) {
      fixes[g] = {};
      for (const [d, f] of m) fixes[g][String(d)] = { ...f, value: f.value.toString() };
    }
    return {
      v: 1,
      ring: this.ring,
      activity: this.activity,
      trades: Object.fromEntries(this.trades),
      intentHistory: Object.fromEntries(this.intentHistory),
      allowanceHistory: Object.fromEntries(this.allowanceHistory),
      approvalHistory: Object.fromEntries(this.approvalHistory),
      fixes,
      fixSigs: Object.fromEntries(this.fixSigs),
      counters: this.counters,
      cursors: this.cursors,
      processed: [...this.processed].slice(-PROCESSED_MAX),
    };
  }

  loadPersisted(p: Persisted): void {
    if (p.v !== 1) return;
    this.ring = p.ring ?? [];
    this.activity = p.activity ?? [];
    this.trades = new Map(Object.entries(p.trades ?? {}));
    this.intentHistory = new Map(Object.entries(p.intentHistory ?? {}));
    this.allowanceHistory = new Map(Object.entries(p.allowanceHistory ?? {}));
    this.approvalHistory = new Map(Object.entries(p.approvalHistory ?? {}));
    for (const [g, days] of Object.entries(p.fixes ?? {})) {
      const m = new Map<number, RingFix>();
      for (const [d, f] of Object.entries(days)) m.set(Number(d), { ...f, value: BigInt(f.value) });
      this.fixes.set(g as GpuId, m);
    }
    this.fixSigs = new Map(Object.entries(p.fixSigs ?? {}));
    this.counters = Object.assign({ intentsExecuted: 0, agentTrades: 0, claimedTotal: "0", wallets: [] as string[] }, p.counters ?? {});
    this.cursors = p.cursors ?? {};
    this.processed = new Set(p.processed ?? []);
  }

  save(): void {
    if (!this.stateDir) return;
    mkdirSync(this.stateDir, { recursive: true });
    const file = join(this.stateDir, "api-state.json");
    writeFileSync(`${file}.tmp`, JSON.stringify(this.toPersisted()));
    renameSync(`${file}.tmp`, file);
  }

  load(): boolean {
    if (!this.stateDir) return false;
    try {
      this.loadPersisted(JSON.parse(readFileSync(join(this.stateDir, "api-state.json"), "utf8")) as Persisted);
      return true;
    } catch {
      return false;
    }
  }
}

function hashBytes(b: Uint8Array): string {
  return Bun.hash(b).toString(16);
}

// ---------------------------------------------------------------------------------------------
// Seeded history (packages/sources/seed/<GPU>.json): display-only points before launch.

const dayOf = (iso: string): number => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

export function loadSeedFile(path: string): SeedFile | null {
  try {
    const j = JSON.parse(readFileSync(path, "utf8")) as {
      until?: string;
      gaps?: { from: string; to: string }[];
      points: { day_id: number; value_u: number; status: string; clouds?: Record<string, number | null> }[];
    };
    return {
      until: j.until ? dayOf(j.until) : null,
      gaps: (j.gaps ?? []).map((g) => ({ from: dayOf(g.from), to: dayOf(g.to) })),
      points: j.points.map((p) => ({
        day: p.day_id,
        value: BigInt(p.value_u),
        status: (p.status.toLowerCase() as SeedPoint["status"]) ?? "full",
        clouds: Object.fromEntries(Object.entries(p.clouds ?? {}).map(([k, v]) => [k, v === null ? null : String(v)])),
      })),
    };
  } catch {
    return null;
  }
}

export function loadSeeds(dir: string): Partial<Record<RealGpuId, SeedFile>> {
  const out: Partial<Record<RealGpuId, SeedFile>> = {};
  for (const g of ["H100", "H200", "B200"] as RealGpuId[]) {
    const s = loadSeedFile(join(dir, `${g}.json`));
    if (s) out[g] = s;
  }
  return out;
}
