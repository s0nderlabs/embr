// Phoenix Legacy market account decoder: header, FIFO market fields, L2 book
// and registered traders. Layout (repr(C), little endian): docs/PHOENIX.md.
import { base58Encode } from "./crypto";
import { MARKET_DISCRIMINANT, MARKET_HEADER_SIZE, MarketStatus } from "./constants";

export interface MarketHeader {
  status: MarketStatus;
  statusName: string;
  bidsSize: number;
  asksSize: number;
  numSeats: number;
  baseDecimals: number;
  baseMint: string;
  baseVault: string;
  /** Base atoms per base lot. */
  baseLotSize: bigint;
  quoteDecimals: number;
  quoteMint: string;
  quoteVault: string;
  /** Quote atoms per quote lot. */
  quoteLotSize: bigint;
  /** Tick size in quote atoms per base unit (embr: 10_000 = $0.01). */
  tickSizeInQuoteAtomsPerBaseUnit: bigint;
  authority: string;
  feeRecipient: string;
  marketSequenceNumber: bigint;
  successor: string;
  rawBaseUnitsPerBaseUnit: number;
}

export interface MarketFields {
  baseLotsPerBaseUnit: bigint;
  tickSizeInQuoteLotsPerBaseUnit: bigint;
  orderSequenceNumber: bigint;
  takerFeeBps: bigint;
  collectedQuoteLotFees: bigint;
  unclaimedQuoteLotFees: bigint;
}

export interface RestingOrder {
  priceInTicks: bigint;
  orderSequenceNumber: bigint;
  traderIndex: bigint;
  numBaseLots: bigint;
  lastValidSlot: bigint;
  lastValidUnixTimestampInSeconds: bigint;
}

export interface Level {
  priceInTicks: bigint;
  /** Quote atoms per base unit; with a 6-dp quote mint this is micro-dollars per token. */
  price: bigint;
  sizeInBaseLots: bigint;
  /** Base atoms (6-dp tokens: micro-tokens, embr's U units). */
  size: bigint;
  /** Size in whole base units (tokens), for display only. */
  sizeUnits: number;
  orders: number;
}

export interface L2Book {
  bids: Level[];
  asks: Level[];
  bestBid: bigint | null;
  bestAsk: bigint | null;
  spread: bigint | null;
}

export interface TraderState {
  trader: string;
  /** 1-based node index, the value Phoenix stores as trader_index on resting orders. */
  traderIndex: number;
  quoteLotsLocked: bigint;
  quoteLotsFree: bigint;
  baseLotsLocked: bigint;
  baseLotsFree: bigint;
}

export interface DecodedMarket {
  header: MarketHeader;
  market: MarketFields;
  book: L2Book;
  traders: TraderState[];
}

const STATUS_NAMES = ["Uninitialized", "Active", "PostOnly", "Paused", "Closed", "Tombstoned"];

class R {
  dv: DataView;
  constructor(public b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  u32(o: number) {
    return this.dv.getUint32(o, true);
  }
  u64(o: number) {
    return this.dv.getBigUint64(o, true);
  }
  key(o: number) {
    return base58Encode(this.b.subarray(o, o + 32));
  }
}

/** Header offsets (bytes from the start of the account). */
export const HEADER_OFFSETS = {
  discriminant: 0,
  status: 8,
  bidsSize: 16,
  asksSize: 24,
  numSeats: 32,
  baseDecimals: 40,
  baseVaultBump: 44,
  baseMint: 48,
  baseVault: 80,
  baseLotSize: 112,
  quoteDecimals: 120,
  quoteVaultBump: 124,
  quoteMint: 128,
  quoteVault: 160,
  quoteLotSize: 192,
  tickSizeInQuoteAtomsPerBaseUnit: 200,
  authority: 208,
  feeRecipient: 240,
  marketSequenceNumber: 272,
  successor: 280,
  rawBaseUnitsPerBaseUnit: 312,
} as const;

// FIFOMarket starts at 576: [u64; 32] padding, six u64 fields, then three red-black trees.
const FIFO = MARKET_HEADER_SIZE;
const FIELDS = FIFO + 256;
const TREES = FIELDS + 48;
const TREE_HEADER = 32; // root u32 + pad [u32;3] + allocator { size u64, bump_index u32, free_list_head u32 }
const ORDER_NODE = 64; // registers [u32;4] + key (price u64, seq u64) + value (4 x u64)
const TRADER_NODE = 144; // registers [u32;4] + key (pubkey) + TraderState (4 x u64 + 8 x u64 pad)

/** Byte size of a market account for the given sizes. */
export function marketAccountSize(bidsSize: number, asksSize: number, numSeats: number): number {
  return TREES + 2 * TREE_HEADER + (bidsSize + asksSize) * ORDER_NODE + TREE_HEADER + numSeats * TRADER_NODE;
}

export function decodeMarketHeader(data: Uint8Array): MarketHeader {
  if (data.length < MARKET_HEADER_SIZE) throw new Error(`market account too small: ${data.length}`);
  const r = new R(data);
  const H = HEADER_OFFSETS;
  if (r.u64(H.discriminant) !== MARKET_DISCRIMINANT) throw new Error("not a Phoenix market (discriminant)");
  const status = Number(r.u64(H.status)) as MarketStatus;
  return {
    status,
    statusName: STATUS_NAMES[status] ?? `Unknown(${status})`,
    bidsSize: Number(r.u64(H.bidsSize)),
    asksSize: Number(r.u64(H.asksSize)),
    numSeats: Number(r.u64(H.numSeats)),
    baseDecimals: r.u32(H.baseDecimals),
    baseMint: r.key(H.baseMint),
    baseVault: r.key(H.baseVault),
    baseLotSize: r.u64(H.baseLotSize),
    quoteDecimals: r.u32(H.quoteDecimals),
    quoteMint: r.key(H.quoteMint),
    quoteVault: r.key(H.quoteVault),
    quoteLotSize: r.u64(H.quoteLotSize),
    tickSizeInQuoteAtomsPerBaseUnit: r.u64(H.tickSizeInQuoteAtomsPerBaseUnit),
    authority: r.key(H.authority),
    feeRecipient: r.key(H.feeRecipient),
    marketSequenceNumber: r.u64(H.marketSequenceNumber),
    successor: r.key(H.successor),
    rawBaseUnitsPerBaseUnit: r.u32(H.rawBaseUnitsPerBaseUnit),
  };
}

/** In-order walk of a sokoban red-black tree; `visit` returns false to stop. */
function walkTree(r: R, treeOff: number, capacity: number, nodeSize: number, visit: (nodeOff: number, index: number) => boolean) {
  const root = r.u32(treeOff);
  const nodes = treeOff + TREE_HEADER;
  const at = (i: number) => nodes + (i - 1) * nodeSize;
  const stack: number[] = [];
  let cur = root;
  let guard = 0;
  while (cur !== 0 || stack.length) {
    if (++guard > 4 * capacity + 8) throw new Error("tree walk did not terminate (corrupt data?)");
    if (cur !== 0) {
      if (cur > capacity) throw new Error(`node index ${cur} out of range`);
      stack.push(cur);
      cur = r.u32(at(cur)); // left
    } else {
      const i = stack.pop()!;
      if (!visit(at(i) + 16, i)) return;
      cur = r.u32(at(i) + 4); // right
    }
  }
}

export interface DecodeOptions {
  /** Number of price levels per side (default 10). */
  depth?: number;
  /** Drop orders expired at this slot / unix time (Phoenix removes them lazily). */
  slot?: bigint;
  unixTimestamp?: bigint;
}

function readOrders(r: R, treeOff: number, capacity: number, depth: number, o: DecodeOptions, header: MarketHeader, baseLotsPerBaseUnit: bigint): Level[] {
  const levels: Level[] = [];
  walkTree(r, treeOff, capacity, ORDER_NODE, (off) => {
    const order: RestingOrder = {
      priceInTicks: r.u64(off),
      orderSequenceNumber: r.u64(off + 8),
      traderIndex: r.u64(off + 16),
      numBaseLots: r.u64(off + 24),
      lastValidSlot: r.u64(off + 32),
      lastValidUnixTimestampInSeconds: r.u64(off + 40),
    };
    const expired =
      (o.slot !== undefined && order.lastValidSlot !== 0n && order.lastValidSlot < o.slot) ||
      (o.unixTimestamp !== undefined &&
        order.lastValidUnixTimestampInSeconds !== 0n &&
        order.lastValidUnixTimestampInSeconds < o.unixTimestamp);
    if (expired) return true;
    const last = levels[levels.length - 1];
    if (last && last.priceInTicks === order.priceInTicks) {
      last.sizeInBaseLots += order.numBaseLots;
      last.orders += 1;
      return true;
    }
    if (levels.length === depth) return false;
    levels.push({
      priceInTicks: order.priceInTicks,
      price: 0n,
      sizeInBaseLots: order.numBaseLots,
      size: 0n,
      sizeUnits: 0,
      orders: 1,
    });
    return true;
  });
  for (const l of levels) {
    l.price = l.priceInTicks * header.tickSizeInQuoteAtomsPerBaseUnit;
    l.size = l.sizeInBaseLots * header.baseLotSize;
    l.sizeUnits = Number(l.sizeInBaseLots) / Number(baseLotsPerBaseUnit);
  }
  return levels;
}

/** Decode the whole market: header, FIFO fields, top-of-book levels, traders. */
export function decodeMarket(data: Uint8Array, opts: DecodeOptions = {}): DecodedMarket {
  const header = decodeMarketHeader(data);
  const need = marketAccountSize(header.bidsSize, header.asksSize, header.numSeats);
  if (data.length < need) throw new Error(`market account is ${data.length} bytes, expected ${need}`);
  const r = new R(data);
  const market: MarketFields = {
    baseLotsPerBaseUnit: r.u64(FIELDS),
    tickSizeInQuoteLotsPerBaseUnit: r.u64(FIELDS + 8),
    orderSequenceNumber: r.u64(FIELDS + 16),
    takerFeeBps: r.u64(FIELDS + 24),
    collectedQuoteLotFees: r.u64(FIELDS + 32),
    unclaimedQuoteLotFees: r.u64(FIELDS + 40),
  };
  const depth = opts.depth ?? 10;
  const bidsOff = TREES;
  const asksOff = bidsOff + TREE_HEADER + header.bidsSize * ORDER_NODE;
  const tradersOff = asksOff + TREE_HEADER + header.asksSize * ORDER_NODE;
  // Bids are keyed with inverted sequence numbers and compare descending, so an
  // in-order walk yields best price first on both sides.
  const bids = readOrders(r, bidsOff, header.bidsSize, depth, opts, header, market.baseLotsPerBaseUnit);
  const asks = readOrders(r, asksOff, header.asksSize, depth, opts, header, market.baseLotsPerBaseUnit);
  const traders: TraderState[] = [];
  walkTree(r, tradersOff, header.numSeats, TRADER_NODE, (off, index) => {
    traders.push({
      trader: r.key(off),
      traderIndex: index,
      quoteLotsLocked: r.u64(off + 32),
      quoteLotsFree: r.u64(off + 40),
      baseLotsLocked: r.u64(off + 48),
      baseLotsFree: r.u64(off + 56),
    });
    return true;
  });
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  return {
    header,
    market,
    book: { bids, asks, bestBid, bestAsk, spread: bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null },
    traders,
  };
}

/**
 * Base atoms in one Phoenix base unit: 10^decimals * raw_base_units_per_base_unit.
 * Phoenix prices (ticks, Level.price) are quote atoms per this unit. Markets made
 * before the raw field existed store 0 there, which Phoenix treats as 1.
 */
export function baseUnitAtoms(header: MarketHeader): bigint {
  return 10n ** BigInt(header.baseDecimals) * BigInt(Math.max(1, header.rawBaseUnitsPerBaseUnit));
}

export interface BookFill {
  /** Base atoms that can fill within the limit (capped at the request, whole base lots only). */
  filled: bigint;
  /** Quote atoms paid (buy) or received (sell) for `filled`, before fees. */
  quote: bigint;
  /** Worst level price touched (micro-dollars per token), null if nothing fills. */
  worstPrice: bigint | null;
  /** True only when the whole request fills; a size off the base lot can never fully fill. */
  full: boolean;
}

/**
 * Walk the decoded book for a taker of `size` base atoms. side "buy" walks the
 * asks, "sell" walks the bids. `limit` (same units as Level.price) bounds the walk.
 * Phoenix fills whole base lots only, so the walk works on `size` rounded down
 * to the base lot. Quote is before taker fees (embr markets charge none).
 *
 * The preview only sees the levels in `book`: decode with enough `depth` for the
 * size (e.g. `depth: Infinity`) and pass the current `slot` / `unixTimestamp`
 * to decodeMarket so expired orders, which Phoenix skips when matching, are not
 * counted as liquidity.
 */
export function walkBook(book: L2Book, header: MarketHeader, side: "buy" | "sell", size: bigint, limit?: bigint): BookFill {
  const levels = side === "buy" ? book.asks : book.bids;
  const want = size > 0n ? size - (size % header.baseLotSize) : 0n;
  let left = want;
  let quote = 0n;
  let worst: bigint | null = null;
  const unit = baseUnitAtoms(header);
  for (const l of levels) {
    if (left <= 0n) break;
    if (limit !== undefined && (side === "buy" ? l.price > limit : l.price < limit)) break;
    const take = l.size < left ? l.size : left;
    quote += (take * l.price) / unit;
    left -= take;
    worst = l.price;
  }
  return { filled: want - left, quote, worstPrice: worst, full: left === 0n && want === size && size > 0n };
}

/** One resting order with its owner, for "my open orders" and cancel-by-id. */
export interface OpenOrder extends RestingOrder {
  side: "bid" | "ask";
  trader: string;
  /** Quote atoms per base unit (micro-dollars per token on embr markets). */
  price: bigint;
  /** Base atoms. */
  size: bigint;
}

/**
 * Every resting order on both sides (expired ones dropped as in decodeMarket), each with its
 * trader's address. `trader` filters to one wallet. The id to cancel an order is
 * (side, priceInTicks, orderSequenceNumber).
 */
export function decodeOrders(data: Uint8Array, opts: DecodeOptions & { trader?: string } = {}): OpenOrder[] {
  const header = decodeMarketHeader(data);
  const need = marketAccountSize(header.bidsSize, header.asksSize, header.numSeats);
  if (data.length < need) throw new Error(`market account is ${data.length} bytes, expected ${need}`);
  const r = new R(data);
  const bidsOff = TREES;
  const asksOff = bidsOff + TREE_HEADER + header.bidsSize * ORDER_NODE;
  const tradersOff = asksOff + TREE_HEADER + header.asksSize * ORDER_NODE;
  const byIndex = new Map<number, string>();
  walkTree(r, tradersOff, header.numSeats, TRADER_NODE, (off, index) => {
    byIndex.set(index, r.key(off));
    return true;
  });
  const out: OpenOrder[] = [];
  for (const [side, off, cap] of [["bid", bidsOff, header.bidsSize], ["ask", asksOff, header.asksSize]] as const) {
    walkTree(r, off, cap, ORDER_NODE, (o) => {
      const order: RestingOrder = {
        priceInTicks: r.u64(o),
        orderSequenceNumber: r.u64(o + 8),
        traderIndex: r.u64(o + 16),
        numBaseLots: r.u64(o + 24),
        lastValidSlot: r.u64(o + 32),
        lastValidUnixTimestampInSeconds: r.u64(o + 40),
      };
      const expired =
        (opts.slot !== undefined && order.lastValidSlot !== 0n && order.lastValidSlot < opts.slot) ||
        (opts.unixTimestamp !== undefined && order.lastValidUnixTimestampInSeconds !== 0n && order.lastValidUnixTimestampInSeconds < opts.unixTimestamp);
      const trader = byIndex.get(Number(order.traderIndex)) ?? "";
      if (!expired && (!opts.trader || opts.trader === trader)) {
        out.push({ ...order, side, trader, price: order.priceInTicks * header.tickSizeInQuoteAtomsPerBaseUnit, size: order.numBaseLots * header.baseLotSize });
      }
      return true;
    });
  }
  return out;
}
