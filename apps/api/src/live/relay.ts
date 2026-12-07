// SSE relay: Helius WebSocket logsSubscribe on the embr program and on every Phoenix market,
// confirmed transactions fetched and decoded (ingest.ts), a ring of the last 500 events with
// ids "slot:signature:n", resume by id, wallet filter, resync, and a gap backfill after every
// reconnect or restart (getSignaturesForAddress until the last processed signature).
import { SSE_RING } from "@embr/client/src/constants";
import type { SseEvent } from "@embr/client/src/types";
import { parseProgramEvents } from "./events";
import { orderActions, swapFills } from "./fills";
import { activityOf, stamp, txPayloads, visible } from "./ingest";
import type { RawTx } from "./rpc";
import type { BookState, LiveState, StoredEvent } from "./state";
import { quotesView } from "./views";

export interface Subscriber {
  wallet?: string;
  send(e: StoredEvent): void;
}

export interface RelayOptions {
  wsUrl: string | null;
  webBase: string;
  /** Our own signers: their limit order traffic stays out of History. */
  ourAddresses?: string[];
  log?: (msg: string) => void;
}

const SWAP_LOG = "Program log: PhoenixInstruction::Swap";
// a wallet's own limit order traffic (History); the keeper's requotes (CancelAllOrders +
// PlaceMultiplePostOnlyOrders) never log these, so they are not fetched
const ORDER_LOGS = new Set(["PlaceLimitOrder", "CancelMultipleOrdersById", "WithdrawFunds"].map((n) => `Program log: PhoenixInstruction::${n}`));

export class Relay {
  readonly st: LiveState;
  readonly opts: RelayOptions;
  subscribers = new Set<Subscriber>();
  wsConnected = false;
  wsConnects = 0;
  lastWsMessageTs = 0;
  txProcessed = 0;
  txErrors = 0;
  private ws: WebSocket | null = null;
  private subs = new Map<number, string>(); // subscription id -> address
  private pendingSubs = new Map<number, string>(); // request id -> address
  private reqId = 1000;
  private queue: string[] = [];
  private queued = new Set<string>();
  private draining = false;
  private bookDirty = false;
  private bookTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private backoffMs = 1000;
  private markets: string[] = [];
  private bookSeq = 0;
  private cursorSlot = 0;
  /** Program signatures seen but not fetched yet (slot, attempts): the cursor stays below them. */
  private failed = new Map<string, { slot: number; tries: number }>();
  private queuedInfo = new Map<string, { slot?: number; program: boolean }>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(st: LiveState, opts: RelayOptions) {
    this.st = st;
    this.opts = opts;
    st.onBookChange = (b, prev) => this.onBookChange(b, prev);
    st.onMarketsChanged = (m) => this.setMarkets(m);
  }

  private log(m: string) {
    this.opts.log?.(m);
  }

  // ------------------------------------------------------------------------------------------
  // Ring + fan-out

  get ring(): StoredEvent[] {
    return this.st.ring;
  }

  push(entries: StoredEvent[]): void {
    for (const e of entries) {
      if (this.st.ring.some((r) => r.id === e.id)) continue;
      this.st.ring.push(e);
      if (this.st.ring.length > SSE_RING) this.st.ring.shift();
      const a = activityOf(this.st, e);
      if (a) this.st.addActivity(a);
      for (const sub of this.subscribers) if (visible(e.ev as SseEvent, sub.wallet)) sub.send(e);
    }
  }

  /** Entries after `since`, or null when `since` is not in the ring (client must resync). */
  replay(since: string): StoredEvent[] | null {
    const i = this.st.ring.findIndex((e) => e.id === since);
    if (i < 0) return null;
    return this.st.ring.slice(i + 1);
  }

  // ------------------------------------------------------------------------------------------
  // Transactions

  /** Decode a fetched transaction into ring entries (state refreshed first so REST agrees with
   *  what the event says by the time a client reacts to it; batch callers refresh once for the
   *  whole batch and pass refresh:false). */
  async ingestTx(tx: RawTx, opts: { refresh?: boolean } = {}): Promise<StoredEvent[]> {
    const signature = tx.transaction.signatures[0]!;
    if (this.st.processed.has(signature)) return [];
    this.st.markProcessed(signature);
    this.failed.delete(signature);
    // the program cursor only moves past transactions that were actually processed, and never
    // past a program signature that could not be fetched yet (the next backfill retries it)
    if (tx.slot >= this.cursorSlot && tx.slot < this.failedFloor() && tx.transaction.message.accountKeys.includes(this.st.programId)) {
      this.cursorSlot = tx.slot;
      this.st.cursors[this.st.programId] = signature;
    }
    if (!tx.meta || tx.meta.err) return [];
    const events = parseProgramEvents(tx.meta.logMessages ?? [], this.st.programId);
    const fills = swapFills(tx);
    const orders = orderActions(tx);
    if (!events.length && !fills.length && !orders.length) return [];
    if (opts.refresh !== false) await this.st.refresh();
    const ts = tx.blockTime ?? this.st.now();
    const payloads = txPayloads(this.st, { signature, slot: tx.slot, ts, events, fills, orders }, { webBase: this.opts.webBase, ourAddresses: this.opts.ourAddresses });
    if (tx.slot > this.st.slot) this.st.slot = tx.slot;
    const entries = stamp({ signature, slot: tx.slot, ts }, payloads);
    this.push(entries);
    this.txProcessed += 1;
    return entries;
  }

  /** True when ingesting this transaction would emit something (so the state must be fresh). */
  private hasNews(tx: RawTx): boolean {
    if (this.st.processed.has(tx.transaction.signatures[0]!) || !tx.meta || tx.meta.err) return false;
    return parseProgramEvents(tx.meta.logMessages ?? [], this.st.programId).length > 0 || swapFills(tx).length > 0 || orderActions(tx).length > 0;
  }

  /** Ingest fetched transactions in slot order with ONE state refresh for the whole batch. */
  private async ingestBatch(txs: RawTx[], refresh = true): Promise<number> {
    txs.sort((a, b) => a.slot - b.slot);
    if (refresh && txs.some((t) => this.hasNews(t))) await this.st.refresh();
    let n = 0;
    for (const tx of txs) {
      try {
        n += (await this.ingestTx(tx, { refresh: false })).length;
      } catch (e) {
        this.txErrors += 1;
        this.log(`[relay] tx ${tx.transaction.signatures[0]!.slice(0, 8)} failed: ${(e as Error).message}`);
      }
    }
    return n;
  }

  private failedFloor(): number {
    let m = Number.POSITIVE_INFINITY;
    for (const f of this.failed.values()) if (f.slot < m) m = f.slot;
    return m;
  }

  /** A signature whose transaction could not be fetched. Program ones hold the cursor back and
   *  are retried by a backfill shortly after (given up after 5 attempts). */
  private fetchFailed(signature: string, info: { slot?: number; program: boolean } | undefined): void {
    this.txErrors += 1;
    if (!info?.program || info.slot === undefined) return;
    const tries = (this.failed.get(signature)?.tries ?? 0) + 1;
    if (tries > 5) {
      this.failed.delete(signature);
      this.log(`[relay] giving up on ${signature.slice(0, 8)} after ${tries - 1} fetch attempts`);
      return;
    }
    this.failed.set(signature, { slot: info.slot, tries });
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.stopped) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.backfill().catch(() => {});
    }, 60_000);
    (this.retryTimer as { unref?: () => void }).unref?.();
  }

  enqueue(signature: string, info?: { slot?: number; program: boolean }): void {
    if (this.st.processed.has(signature) || this.queued.has(signature)) return;
    this.queued.add(signature);
    if (info) this.queuedInfo.set(signature, info);
    this.queue.push(signature);
    void this.drain();
  }

  private async fetchTx(signature: string): Promise<RawTx | null> {
    const rpc = this.st.rpc;
    if (!rpc) return null;
    // a confirmed tx can take a moment to be served by getTransaction
    for (let i = 0; i < 8; i++) {
      try {
        const tx = await rpc.getTransaction(signature);
        if (tx) return tx;
      } catch {
        /* retry */
      }
      await new Promise((r) => setTimeout(r, 750 * (i + 1)));
    }
    return null;
  }

  /** Fetch everything queued (small concurrency), then ingest it as one batch. */
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length) {
        const batch = this.queue.splice(0);
        const txs: RawTx[] = [];
        for (let i = 0; i < batch.length; i += 6) {
          const chunk = batch.slice(i, i + 6);
          const got = await Promise.all(chunk.map((sig) => this.fetchTx(sig).catch(() => null)));
          chunk.forEach((sig, j) => {
            const info = this.queuedInfo.get(sig);
            this.queued.delete(sig);
            this.queuedInfo.delete(sig);
            const tx = got[j];
            if (tx) txs.push(tx);
            else this.fetchFailed(sig, info);
          });
        }
        await this.ingestBatch(txs);
      }
    } finally {
      this.draining = false;
    }
  }

  /** Process every signature on the program and the markets since the last cursor, oldest
   *  first. First start (no cursor): the newest `firstLimit` per address. */
  async backfill(firstLimit = 150, marketLimit = 25): Promise<number> {
    const rpc = this.st.rpc;
    if (!rpc) return 0;
    const all = new Map<string, { slot: number; program: boolean }>();
    // program: everything since the last processed program signature (or the newest firstLimit);
    // markets: only the newest few (the maker requotes constantly, user swaps are rare)
    const plan: [string, { limit: number; until?: string }][] = [
      [this.st.programId, this.st.cursors[this.st.programId] ? { limit: 1000, until: this.st.cursors[this.st.programId] } : { limit: firstLimit }],
      ...[...this.st.marketIndex.keys()].map((m): [string, { limit: number }] => [m, { limit: marketLimit }]),
    ];
    for (const [a, o] of plan) {
      try {
        const sigs = await rpc.getSignaturesForAddress(a, o);
        const program = a === this.st.programId;
        for (const x of sigs) {
          if (x.err || this.st.processed.has(x.signature)) continue;
          const prev = all.get(x.signature);
          all.set(x.signature, { slot: x.slot, program: program || !!prev?.program });
        }
      } catch (e) {
        this.log(`[relay] backfill ${a.slice(0, 8)}: ${(e as Error).message}`);
      }
    }
    const ordered = [...all.entries()].sort((a, b) => a[1].slot - b[1].slot).map(([s]) => s);
    if (!ordered.length) return 0;
    // prefetch with small concurrency, then ingest in slot order after one refresh
    const txs: RawTx[] = [];
    for (let i = 0; i < ordered.length; i += 6) {
      const chunk = ordered.slice(i, i + 6);
      const got = await Promise.all(chunk.map((s) => rpc.getTransaction(s).catch(() => null)));
      chunk.forEach((s, j) => {
        const tx = got[j];
        if (tx) txs.push(tx);
        else this.fetchFailed(s, all.get(s));
      });
    }
    await this.st.refresh();
    const n = await this.ingestBatch(txs, false);
    this.log(`[relay] backfill: ${ordered.length} txs, ${n} events`);
    return n;
  }

  // ------------------------------------------------------------------------------------------
  // Books (from refresh diffs)

  private onBookChange(b: BookState, _prev: { bestBid: bigint | null; bestAsk: bigint | null } | null): void {
    const slot = this.st.slot;
    const ts = this.st.now();
    const ev = { type: "book_updated", series: b.series, side: b.side, bestBid: b.decoded.book.bestBid?.toString() ?? null, bestAsk: b.decoded.book.bestAsk?.toString() ?? null, ts, slot, signature: null };
    const key = `book-${b.market.slice(0, 8)}-${ts}-${++this.bookSeq}`;
    const entries: StoredEvent[] = [{ id: `${slot}:${key}:0`, ev }];
    if (b.side === "long") {
      const q = quotesView(this.st, b.series, ts);
      if (q) entries.push({ id: `${slot}:${key}:1`, ev: { type: "quote_updated", series: b.series, bid: q.bid, ask: q.ask, validUntil: q.validUntil, ts, slot, signature: null } });
    }
    this.push(entries);
  }

  /** A maker requote (no swap) only changes the book: re-read market accounts, debounced. */
  private markBooksDirty(): void {
    this.bookDirty = true;
    if (this.bookTimer) return;
    this.bookTimer = setTimeout(async () => {
      this.bookTimer = null;
      if (!this.bookDirty) return;
      this.bookDirty = false;
      try {
        await this.st.refreshBooks();
      } catch {
        /* next refresh */
      }
    }, 1500);
  }

  // ------------------------------------------------------------------------------------------
  // WebSocket

  setMarkets(markets: string[]): void {
    const old = new Set(this.markets);
    this.markets = markets;
    if (!this.ws || !this.wsConnected) return;
    for (const m of markets) if (!old.has(m)) this.subscribe(m);
  }

  start(): void {
    if (!this.opts.wsUrl) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.ws?.close();
    this.ws = null;
  }

  private subscribe(address: string): void {
    const id = ++this.reqId;
    this.pendingSubs.set(id, address);
    this.ws?.send(JSON.stringify({ jsonrpc: "2.0", id, method: "logsSubscribe", params: [{ mentions: [address] }, { commitment: "confirmed" }] }));
  }

  private connect(): void {
    if (this.stopped || !this.opts.wsUrl) return;
    const ws = new WebSocket(this.opts.wsUrl);
    this.ws = ws;
    ws.onopen = () => {
      this.wsConnected = true;
      this.wsConnects += 1;
      this.backoffMs = 1000;
      this.subs.clear();
      this.pendingSubs.clear();
      this.subscribe(this.st.programId);
      for (const m of this.markets) this.subscribe(m);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        try {
          (ws as unknown as { ping?: () => void }).ping?.();
        } catch {
          /* ignore */
        }
      }, 30_000);
      this.log(`[relay] ws connected (${this.markets.length} markets)`);
      // anything missed while disconnected
      if (this.wsConnects > 1) void this.backfill().catch(() => {});
    };
    ws.onmessage = (m) => {
      this.lastWsMessageTs = this.st.now();
      let j: { id?: number; result?: number; method?: string; params?: { subscription: number; result: { context: { slot: number }; value: { signature: string; err: unknown; logs: string[] } } } };
      try {
        j = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (j.id !== undefined && typeof j.result === "number") {
        const a = this.pendingSubs.get(j.id);
        if (a) this.subs.set(j.result, a);
        this.pendingSubs.delete(j.id);
        return;
      }
      if (j.method !== "logsNotification" || !j.params) return;
      const v = j.params.result.value;
      if (v.err) return;
      const addr = this.subs.get(j.params.subscription);
      if (j.params.result.context.slot > this.st.slot) this.st.slot = j.params.result.context.slot;
      const slot = j.params.result.context.slot;
      if (addr === this.st.programId) {
        this.enqueue(v.signature, { slot, program: true });
      } else if (addr) {
        if (v.logs.some((l) => l === SWAP_LOG || ORDER_LOGS.has(l))) this.enqueue(v.signature, { slot, program: false });
        this.markBooksDirty();
      }
    };
    ws.onclose = () => {
      this.wsConnected = false;
      if (this.pingTimer) clearInterval(this.pingTimer);
      if (this.stopped) return;
      this.log(`[relay] ws closed, reconnect in ${this.backoffMs} ms`);
      setTimeout(() => this.connect(), this.backoffMs);
      this.backoffMs = Math.min(30_000, this.backoffMs * 2);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }
}
