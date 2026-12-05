import { describe, expect, test } from "bun:test";
import { math } from "@embr/client";
import { bidCost, fitLevels, seriesQuotes, shortFair, sideQuotes, TICK } from "../src/quote";

const P = { spreadBps: 100, levels: 2, levelSize: 20_000_000n, levelStepTicks: 2n };

describe("quotes (DESIGN band example: five days at $4.59, F $2.25, C $9.20, N 31)", () => {
  const band = math.bandFromSum5(5n * 4_590_000n);
  const st0 = math.newSeries(31, band.floor, band.cap, 4_590_000n);

  test("band", () => {
    expect(band).toEqual({ floor: 2_250_000n, cap: 9_200_000n });
  });

  test("long and short fair, 1% spread, two levels, sizes on TRADE_LOT", () => {
    const q = seriesQuotes(st0, 4_590_000n, P);
    expect(q.long.fair).toBe(4_590_000n);
    expect(q.long.bids).toEqual([{ priceInTicks: 456n, lots: 2000n }, { priceInTicks: 454n, lots: 2000n }]);
    expect(q.long.asks).toEqual([{ priceInTicks: 462n, lots: 2000n }, { priceInTicks: 464n, lots: 2000n }]);
    expect(q.short.fair).toBe(4_610_000n);
    expect(shortFair(st0, 4_590_000n)).toBe(4_610_000n);
    expect(q.short.bids[0]!.priceInTicks).toBe(458n);
    expect(q.short.asks[0]!.priceInTicks).toBe(464n);
    // long fair + short fair = C when N divides everything
    expect(q.long.fair + q.short.fair).toBe(9_200_000n);
  });

  test("final month: no quotes", () => {
    let st = st0;
    for (let i = 0; i < 31; i++) st = math.applyDay(st, 4_590_000n).series;
    const q = seriesQuotes(st, 4_590_000n, P);
    expect(q.long.bids.length + q.long.asks.length + q.short.bids.length + q.short.asks.length).toBe(0);
  });

  test("an index above the cap pins the ask at the cone top and keeps bid < ask", () => {
    let st = st0;
    for (let i = 0; i < 30; i++) st = math.applyDay(st, 20_000_000n).series; // every day clamps to C
    const q = seriesQuotes(st, 20_000_000n, P);
    const hi = math.coneBounds(st).high / TICK;
    for (const a of q.long.asks) expect(a.priceInTicks <= hi).toBe(true);
    if (q.long.bids[0] && q.long.asks[0]) expect(q.long.bids[0].priceInTicks < q.long.asks[0].priceInTicks).toBe(true);
  });

  test("property: every quote sits on a tick inside the cone and never crosses (2,000 random months)", () => {
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648), seed % n);
    for (let t = 0; t < 2000; t++) {
      const first = BigInt(100_000 + rnd(20_000_000));
      const firstT = first - (first % TICK) + TICK;
      let band;
      try {
        band = math.bandFromSum5(5n * firstT);
      } catch {
        continue;
      }
      const n = 28 + rnd(4);
      let st = math.newSeries(n, band.floor, band.cap, firstT);
      const k = rnd(n);
      for (let i = 0; i < k; i++) st = math.applyDay(st, BigInt(rnd(30_000_000)) + 100_000n).series;
      const x = BigInt(rnd(30_000_000)) + 100_000n;
      const p = { spreadBps: 1 + rnd(400), levels: 1 + rnd(3), levelSize: BigInt(1 + rnd(50)) * 10_000n, levelStepTicks: BigInt(rnd(4)) };
      const q = seriesQuotes(st, x, p);
      for (const [side, cone] of [[q.long, math.coneBounds(st)], [q.short, math.coneBoundsShort(st)]] as const) {
        const lowT = (cone.low + TICK - 1n) / TICK;
        const highT = cone.high / TICK;
        for (const l of [...side.bids, ...side.asks]) {
          expect(l.priceInTicks >= lowT && l.priceInTicks <= highT && l.priceInTicks >= 1n).toBe(true);
          expect(l.lots * 10_000n).toBe(p.levelSize);
        }
        if (side.bids[0] && side.asks[0]) expect(side.bids[0].priceInTicks < side.asks[0].priceInTicks).toBe(true);
      }
    }
  });

  test("a cone narrower than one tick quotes nothing", () => {
    expect(sideQuotes(4_595_000n, 4_591_000n, 4_599_000n, P).bids).toEqual([]);
  });
});

describe("fitLevels", () => {
  const lv = [{ priceInTicks: 456n, lots: 2000n }, { priceInTicks: 454n, lots: 2000n }];
  test("bid cost is price x size exactly", () => {
    expect(bidCost(lv[0]!)).toBe(91_200_000n); // 20 tokens at $4.56
  });
  test("budget shrinks the last level to whole lots", () => {
    const out = fitLevels(lv, 100_000_000n, bidCost);
    expect(out[0]).toEqual(lv[0]);
    expect(out[1]!.lots).toBe(((100_000_000n - 91_200_000n) * 100n) / (454n * 10_000n) / 1n);
    expect(out.reduce((a, l) => a + bidCost(l), 0n) <= 100_000_000n).toBe(true);
  });
  test("asks limited by tokens held (in lots)", () => {
    expect(fitLevels(lv, 2500n, (l) => l.lots)).toEqual([lv[0]!, { ...lv[1]!, lots: 500n }]);
    expect(fitLevels(lv, 0n, (l) => l.lots)).toEqual([]);
  });
});
