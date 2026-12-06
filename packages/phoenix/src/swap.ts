// The user's trade: "buy (or sell) q tokens, paying at most (or receiving at
// least) p per token", as one Phoenix Swap (IOC, full fill or nothing).
import {
  SelfTradeBehavior, Side, type PhoenixInstruction } from "./constants";
import { swap } from "./instructions";
import { baseUnitAtoms, type MarketHeader } from "./market";

export interface UserSwapArgs {
  market: string;
  /** Decoded header of `market` (gives mints, vaults, lot and tick sizes). */
  header: MarketHeader;
  /**
   * The market's taker fee, from `decodeMarket(data).market.takerFeeBps` (it is not
   * in the header). embr markets charge 0, which keeps quoteBound exact.
   */
  takerFeeBps: bigint;
  /** The wallet signing the transaction. */
  trader: string;
  /** Base atoms (6 dp). Must be a multiple of the base lot (embr TRADE_LOT = 10_000). */
  q: bigint;
  /** Limit in quote atoms per base unit (micro-dollars per token). */
  p: bigint;
  /** Token accounts; default the trader's associated token accounts (create them idempotently first). */
  baseAccount?: string;
  quoteAccount?: string;
}

export interface UserSwap {
  instruction: PhoenixInstruction;
  numBaseLots: bigint;
  priceInTicks: bigint;
  /**
   * Buy: the most quote atoms that can leave the wallet, ceil(q * limit / unit) plus
   * the taker fee. Sell: the least that arrives, floor(q * limit / unit) minus the fee.
   * With a fee the bound adds one quote lot of slack for Phoenix's lot rounding.
   */
  quoteBound: bigint;
}

function lotsAndTicks(a: UserSwapArgs, side: Side) {
  const h = a.header;
  if (a.q <= 0n) throw new Error("q must be positive");
  if (a.q % h.baseLotSize !== 0n) throw new Error(`q=${a.q} is not a multiple of the base lot ${h.baseLotSize}`);
  if (a.p <= 0n) throw new Error("p must be positive");
  const tick = h.tickSizeInQuoteAtomsPerBaseUnit;
  // A buy limit rounds down to a tick (never pay above p); a sell limit rounds up (never receive below p).
  const priceInTicks = side === Side.Bid ? a.p / tick : (a.p + tick - 1n) / tick;
  if (priceInTicks === 0n) throw new Error("limit is below one tick");
  return { numBaseLots: a.q / h.baseLotSize, priceInTicks };
}

function build(a: UserSwapArgs, side: Side): UserSwap {
  const { numBaseLots, priceInTicks } = lotsAndTicks(a, side);
  if (a.takerFeeBps < 0n || a.takerFeeBps >= 10_000n) throw new Error(`takerFeeBps=${a.takerFeeBps} out of range`);
  const unit = baseUnitAtoms(a.header);
  const limitAtoms = priceInTicks * a.header.tickSizeInQuoteAtomsPerBaseUnit;
  const num = a.q * limitAtoms;
  const matched = side === Side.Bid ? (num + unit - 1n) / unit : num / unit;
  // Phoenix charges ceil(matched * bps / 10_000) on top of a buy and off a sell.
  const fee = a.takerFeeBps === 0n ? 0n : (matched * a.takerFeeBps + 9_999n) / 10_000n + a.header.quoteLotSize;
  const quoteBound = side === Side.Bid ? matched + fee : matched > fee ? matched - fee : 0n;
  const instruction = swap({
    market: a.market,
    trader: a.trader,
    baseMint: a.header.baseMint,
    quoteMint: a.header.quoteMint,
    baseVault: a.header.baseVault,
    quoteVault: a.header.quoteVault,
    baseAccount: a.baseAccount,
    quoteAccount: a.quoteAccount,
    side,
    priceInTicks,
    numBaseLots,
    minBaseLotsToFill: numBaseLots,
    // A wallet with resting limit orders (open book) would abort its own instant trade on a
    // self-cross under the default Abort; CancelProvide cancels the wallet's own order instead
    // (its funds become free funds in the market: withdrawFills / GET /v1/orders unsettled).
    selfTradeBehavior: SelfTradeBehavior.CancelProvide,
  });
  return { instruction, numBaseLots, priceInTicks, quoteBound };
}

/** Buy q base atoms at a limit of p micro-dollars per token, full fill or the transaction fails. */
export function buildUserBuy(a: UserSwapArgs): UserSwap {
  return build(a, Side.Bid);
}

/** Sell q base atoms for at least p micro-dollars per token, full fill or the transaction fails. */
export function buildUserSell(a: UserSwapArgs): UserSwap {
  return build(a, Side.Ask);
}
