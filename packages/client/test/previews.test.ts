// Previews against deterministic Phoenix books. Expected numbers are worked out by hand from
// DESIGN section 3 (not by calling the code under test):
//   series dH100 Dec 2026 fixture: N = 31, k = 12, S = 55_030_000, F = $2.25, C = $9.20, x = $4.59
//   Long  worst = q (S + 19 F) / (31 U), best = q (S + 19 C) / (31 U)
//   Short worst = q (12 C - S) / (31 U), best = q (31 C - S - 19 F) / (31 U)
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { decodeMarket, type L2Book, type Level, type MarketHeader } from "@embr/phoenix";
import {
  CLASSIC_RENT,
  dailyPay,
  exitPreview,
  intentPreview,
  lockCostPreview,
  lockIncomePreview,
  payoutBounds,
  tradePreview,
  type TradeContext,
} from "../src/previews";
import { owed, type SeriesMath } from "../src/math";

const PHX = join(import.meta.dir, "..", "..", "phoenix", "test", "fixtures");
// The Dec 5 devnet proof market (real bytes): one ask level, 6 tokens @ $4.60, Active, 0 bps fee.
const real = decodeMarket(new Uint8Array(gunzipSync(readFileSync(join(PHX, "market-EaRhx-devnet.bin.gz")))), { depth: Infinity });
const H: MarketHeader = real.header;

function lvl(price: bigint, tokens: bigint): Level {
  const size = tokens * 1_000_000n;
  return { priceInTicks: price / 10_000n, price, sizeInBaseLots: size / 10_000n, size, sizeUnits: Number(tokens), orders: 1 };
}
function book(asks: Level[], bids: Level[]): L2Book {
  return {
    asks,
    bids,
    bestAsk: asks[0]?.price ?? null,
    bestBid: bids[0]?.price ?? null,
    spread: asks[0] && bids[0] ? asks[0].price - bids[0].price : null,
  };
}
// Long book: asks 1 @ 4.61, 1 @ 4.62, 2 @ 4.65; bids 1 @ 4.57, 2 @ 4.56.
const longBook = book([lvl(4_610_000n, 1n), lvl(4_620_000n, 1n), lvl(4_650_000n, 2n)], [lvl(4_570_000n, 1n), lvl(4_560_000n, 2n)]);
// Short book: asks 3 @ 4.63; bids 1 @ 4.55.
const shortBook = book([lvl(4_630_000n, 3n)], [lvl(4_550_000n, 1n)]);

const SERIES: SeriesMath = { n: 31, k: 12, s: 55_030_000n, floor: 2_250_000n, cap: 9_200_000n, lastX: 4_590_000n };
const RENT = { ata: 2_039_280n, position: 2_540_400n, intent: 2_317_680n };

function ctx(over: Partial<TradeContext> = {}): TradeContext {
  return {
    series: SERIES,
    x: 4_590_000n,
    long: { market: "L", header: H, book: longBook, takerFeeBps: 0n },
    short: { market: "S", header: H, book: shortBook, takerFeeBps: 0n },
    rent: RENT,
    missingAtas: { long: true, short: false, usd: false },
    now: 1_800_000_000,
    ...over,
  };
}

describe("payout math", () => {
  test("bounds and daily pay match DESIGN section 3", () => {
    expect(payoutBounds(SERIES, "long", 2_000_000n)).toEqual({ worst: 6_308_387n, best: 14_827_741n });
    expect(payoutBounds(SERIES, "short", 1_000_000n)).toEqual({ worst: 1_786_129n, best: 6_045_806n });
    expect(dailyPay(SERIES, "long", 2_000_000n, 4_590_000n)).toBe(150_967n);
    expect(dailyPay(SERIES, "short", 1_000_000n, 4_590_000n)).toBe(148_709n);
    // Clamped: an index above the cap pays a Long (C - F) per day, a Short nothing.
    expect(dailyPay(SERIES, "long", 31_000_000n, 99_000_000n)).toBe(6_950_000n);
    expect(dailyPay(SERIES, "short", 31_000_000n, 99_000_000n)).toBe(0n);
  });
});

describe("paidNow", () => {
  test("a daily lock pays back series.owed for the filled q; a plain buy pays back nothing", () => {
    const c = ctx();
    const p = lockCostPreview(c, 2_000_000n);
    expect(BigInt(p.paidNow)).toBe(owed(c.series, "long", 2_000_000n));
    expect(tradePreview(c, { side: "long", action: "buy", q: 2_000_000n }).paidNow).toBe("0");
  });
});

describe("lockCostPreview", () => {
  test("2 tokens walk two ask levels", () => {
    const p = lockCostPreview(ctx(), 2_000_000n);
    expect(p).toEqual({
      ok: true,
      venue: "phoenix",
      avgPrice: "4615000",
      worstPrice: "4620000",
      bestPrice: "4610000",
      slippageBps: 21,
      feeUsd: "0",
      maxFillable: "4000000",
      cost: "9230000",
      maxLoss: "2921613",
      bestCase: "5597741",
      worstCase: "-2921613",
      dailyPayEstimate: "150967",
      paidNow: owed(ctx().series, "long", 2_000_000n).toString(),
      // Long ATA missing + the Position.
      rentLamports: String(2_039_280n + 2_540_400n),
      networkFeeLamports: "5000",
    });
  });

  test("too big: ok false, NotEnoughLiquidity, money fields for maxFillable (4 tokens)", () => {
    const p = lockCostPreview(ctx(), 10_000_000n);
    expect(p.ok).toBe(false);
    expect(p.error).toBe("NotEnoughLiquidity");
    expect(p.maxFillable).toBe("4000000");
    expect(p.cost).toBe("18530000");
    expect(p.avgPrice).toBe("4632500");
    expect(p.worstPrice).toBe("4650000");
    expect(p.slippageBps).toBe(86);
    expect(p.maxLoss).toBe(String(18_530_000n - 12_616_774n));
    expect(p.bestCase).toBe(String(29_655_483n - 18_530_000n));
    expect(p.worstCase).toBe(String(12_616_774n - 18_530_000n));
  });

  test("a max price below the walk: SlippageTooHigh, maxFillable counts only levels within the limit", () => {
    const p = lockCostPreview(ctx(), 4_000_000n, { maxPrice: 4_620_000n });
    expect(p.ok).toBe(false);
    expect(p.error).toBe("SlippageTooHigh");
    expect(p.maxFillable).toBe("2000000");
    expect(p.cost).toBe("9230000");
  });

  test("insufficient tUSD flips ok with the full-q money fields kept", () => {
    const p = lockCostPreview(ctx({ balances: { usd: 9_000_000n } }), 2_000_000n);
    expect(p.ok).toBe(false);
    expect(p.error).toBe("InsufficientFunds");
    expect(p.cost).toBe("9230000");
  });

  test("lot, zero, month final and missing market errors", () => {
    expect(lockCostPreview(ctx(), 2_005_000n).error).toBe("NotTradeLot");
    expect(lockCostPreview(ctx(), 0n).error).toBe("ZeroAmount");
    expect(lockCostPreview(ctx({ series: { ...SERIES, k: 31 } }), 1_000_000n).error).toBe("MonthFinal");
    expect(lockCostPreview(ctx({ long: undefined }), 1_000_000n).error).toBe("BadMarket");
    const paused = { ...H, status: 3 as MarketHeader["status"] };
    expect(lockCostPreview(ctx({ long: { market: "L", header: paused, book: longBook, takerFeeBps: 0n } }), 1_000_000n).error).toBe("BadMarket");
  });

  test("a taker fee is charged on top of a buy (ceil) and reported", () => {
    const p = lockCostPreview(ctx({ long: { market: "L", header: H, book: longBook, takerFeeBps: 5n } }), 2_000_000n);
    // fee = ceil(9_230_000 * 5 / 10_000) = 4_615
    expect(p.feeUsd).toBe("4615");
    expect(p.cost).toBe("9234615");
  });

  test("against the real devnet proof market: 4 tokens cost exactly what the devnet buy paid", () => {
    const c = ctx({ long: { market: "EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V", header: real.header, book: real.book, takerFeeBps: real.market.takerFeeBps } });
    const p = lockCostPreview(c, 4_000_000n);
    expect(p.ok).toBe(true);
    expect(p.cost).toBe("18400000"); // docs/PHOENIX.md: CPI buy 4 @ <= $4.65, quote -18_400_000
    expect(p.avgPrice).toBe("4600000");
    expect(p.slippageBps).toBe(0);
    expect(p.maxFillable).toBe("6000000");
    const big = lockCostPreview(c, 7_000_000n);
    expect(big.ok).toBe(false);
    expect(big.error).toBe("NotEnoughLiquidity");
    expect(big.cost).toBe("27600000"); // 6 tokens @ 4.60
  });
});

describe("lockIncomePreview", () => {
  test("1 Short token", () => {
    const p = lockIncomePreview(ctx(), 1_000_000n);
    expect(p.ok).toBe(true);
    expect(p.cost).toBe("4630000");
    expect(p.maxLoss).toBe(String(4_630_000n - 1_786_129n));
    expect(p.bestCase).toBe(String(6_045_806n - 4_630_000n));
    expect(p.worstCase).toBe(String(1_786_129n - 4_630_000n));
    expect(p.dailyPayEstimate).toBe("148709");
    // Short ATA exists in this context: only the Position rent.
    expect(p.rentLamports).toBe("2540400");
  });
});

describe("sell preview", () => {
  test("2 Long tokens into the bids", () => {
    const p = tradePreview(ctx({ balances: { long: 5_000_000n } }), { side: "long", action: "sell", q: 2_000_000n });
    expect(p.ok).toBe(true);
    expect(p.cost).toBe("9130000");
    expect(p.bestPrice).toBe("4570000");
    expect(p.worstPrice).toBe("4560000");
    expect(p.slippageBps).toBe(21);
    expect(p.bestCase).toBe("2821613"); // proceeds - worst payout
    expect(p.worstCase).toBe("-5697741"); // proceeds - best payout
    expect(p.maxLoss).toBe("5697741");
    expect(p.dailyPayEstimate).toBe("0");
    expect(p.rentLamports).toBe("0");
  });
  test("selling more than held is InsufficientFunds", () => {
    const p = tradePreview(ctx({ balances: { long: 1_000_000n } }), { side: "long", action: "sell", q: 2_000_000n });
    expect(p.ok).toBe(false);
    expect(p.error).toBe("InsufficientFunds");
  });
});

describe("exitPreview", () => {
  test("unstream + sell: proceeds - repay, rent refunded", () => {
    const p = exitPreview(ctx({ balances: { usd: 10_000_000n }, missingAtas: {} }), { side: "long", q: 2_000_000n, paid: 3_154_193n });
    expect(p).toEqual({
      ok: true,
      venue: "phoenix",
      proceeds: "9130000",
      repay: "3154193",
      net: String(9_130_000n - 3_154_193n),
      rentLamports: "-2540400",
      networkFeeLamports: "5000",
    });
  });
  test("not enough tUSD to hand back paid: needsUsd", () => {
    const p = exitPreview(ctx({ balances: { usd: 1_000_000n } }), { side: "long", q: 2_000_000n, paid: 3_154_193n });
    expect(p.ok).toBe(false);
    expect(p.error).toBe("InsufficientFunds");
    expect(p.needsUsd).toBe("2154193");
  });
  test("sub-lot dust is not sold; closed and thin books are errors", () => {
    const p = exitPreview(ctx(), { side: "long", q: 1_000_100n, paid: 0n });
    expect(p.proceeds).toBe("4570000");
    expect(exitPreview(ctx(), { side: "long", q: 1_000_000n, paid: 0n, closed: true }).error).toBe("PositionClosed");
    expect(exitPreview(ctx(), { side: "long", q: 9_000_000n, paid: 0n }).error).toBe("NotEnoughLiquidity");
    expect(exitPreview(ctx(), { side: "long", q: 5_000n, paid: 0n }).error).toBe("NotTradeLot");
  });
  test("rent: missing ATAs are charged; the Position rent goes to its rent_payer, not always the user", () => {
    const r = { side: "long" as const, q: 1_000_000n, paid: 0n };
    // Long ATA missing (ctx default): user pays 2_039_280, gets 2_540_400 back.
    expect(exitPreview(ctx(), r).rentLamports).toBe(String(RENT.ata - RENT.position));
    expect(exitPreview(ctx({ missingAtas: { usd: true } }), r).rentLamports).toBe(String(RENT.ata - RENT.position));
    // Same owner and rent payer: refunded to the user.
    expect(exitPreview(ctx({ missingAtas: {} }), { ...r, owner: "A", rentPayer: "A" }).rentLamports).toBe(String(-RENT.position));
    // Opened by execute_intent: the executor paid the rent and gets it back, the user nothing.
    expect(exitPreview(ctx({ missingAtas: {} }), { ...r, owner: "A", rentPayer: "EXEC" }).rentLamports).toBe("0");
    expect(exitPreview(ctx(), { ...r, owner: "A", rentPayer: "EXEC" }).rentLamports).toBe(String(RENT.ata));
  });
});

describe("intentPreview", () => {
  test("escrow and refunds", () => {
    const p = intentPreview(ctx(), { side: "long", q: 2_000_000n, maxPrice: 4_650_000n, expiry: 1_800_086_400 });
    expect(p).toEqual({
      ok: true,
      escrowUsd: "9300000",
      refundOnExecute: "70000", // filled now at 9_230_000
      refundOnExpiry: "9300000",
      expiryTs: 1_800_086_400,
      rentLamports: String(2_317_680n + 2_039_280n),
      networkFeeLamports: "5000",
    });
  });
  test("errors", () => {
    expect(intentPreview(ctx(), { side: "long", q: 2_000_000n, maxPrice: 4_650_000n, expiry: 1_700_000_000 }).error).toBe("IntentExpired");
    expect(intentPreview(ctx(), { side: "long", q: 2_005_000n, maxPrice: 4_650_000n, expiry: 1_900_000_000 }).error).toBe("NotTradeLot");
    expect(intentPreview(ctx(), { side: "long", q: 2_000_000n, maxPrice: 4_655_000n, expiry: 1_900_000_000 }).error).toBe("BadParams");
    const poor = intentPreview(ctx({ balances: { usd: 1n } }), { side: "long", q: 2_000_000n, maxPrice: 4_650_000n, expiry: 1_900_000_000 });
    expect(poor.error).toBe("InsufficientFunds");
    // Not fillable now under max price: worst case is a fill at max_price, nothing back.
    expect(intentPreview(ctx(), { side: "long", q: 2_000_000n, maxPrice: 4_600_000n, expiry: 1_900_000_000 }).refundOnExecute).toBe("0");
  });
});

test("classic rent table is the 2-year exemption of each account size", () => {
  expect(CLASSIC_RENT.ata).toBe(2_039_280n);
  expect(CLASSIC_RENT.position > 0n && CLASSIC_RENT.intent > 0n).toBe(true);
});
