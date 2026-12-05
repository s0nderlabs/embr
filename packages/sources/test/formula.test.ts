import { describe, expect, test } from "bun:test";
import { computeDay, computeDays, dayIdOf, dayPriceU, dayRange, heldCount, heldMaskOf, hourly, medianU, statusOf } from "../src/formula";
import { centRound, median } from "../../client/src/math";
import { centU } from "../src/money";
import type { CloudId, HourReading, ParseState } from "../src/types";

const D = "2026-12-06";
const START = Date.parse(`${D}T00:00:00Z`) / 1000;

function r(hour: number, value_u: number, state: ParseState = "OK", minute = 10, day = START): HourReading {
  return { fetched_at: day + hour * 3600 + minute * 60, url: "https://x", sha256: "00", parser: "t/1", state, value_u: state === "OK" ? value_u : 0 };
}
function hours(n: number, value_u: number, day = START): HourReading[] {
  return Array.from({ length: n }, (_, h) => r(h, value_u, "OK", 10, day));
}

describe("median and cent", () => {
  test("odd count takes the middle", () => {
    expect(medianU([4_590_000, 2_990_000, 8_070_000])).toBe(4_590_000);
  });
  test("even count: floor mean of the two middles, then cent half up", () => {
    // middles 4.50 and 4.59 -> 4.545 -> 4.55
    expect(medianU([5_560_000, 4_500_000, 4_590_000, 8_070_000, 2_990_000, 3_840_000])).toBe(4_550_000);
    // middles 1.000001 and 1.000002 -> floor 1.000001 -> 1.00
    expect(medianU([1_000_001, 1_000_002])).toBe(1_000_000);
    // middles 4.505 and 4.506 -> floor 4.5055 = 4.505 (4_505_500) -> cent half up 4.51
    expect(medianU([4_505_000, 4_506_000])).toBe(4_510_000);
  });
  test("cent rounds half up", () => {
    expect(centU(4_545_000)).toBe(4_550_000);
    expect(centU(4_544_999)).toBe(4_540_000);
    expect(centU(5_000)).toBe(10_000);
    expect(centU(4_999)).toBe(0);
  });
  test("empty median is null; negative or fractional input throws", () => {
    expect(medianU([])).toBeNull();
    expect(() => medianU([1.5])).toThrow();
    expect(() => medianU([-1])).toThrow();
  });
  test("agrees with the client mirror of the program (packages/client math.ts)", () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let k = 0; k < 300; k++) {
      const n = 1 + (rnd() % 16);
      const v = Array.from({ length: n }, () => 100_000 + (rnd() % 20_000_000));
      expect(BigInt(medianU(v)!)).toBe(centRound(median(v)));
    }
  });
  test("matches the program rule: sort, middle(s), cent", () => {
    // same numbers in any order give the same answer
    const v = [7_400_000, 5_400_000, 8_140_000, 3_490_000, 5_000_000];
    expect(medianU(v)).toBe(medianU([...v].reverse()));
    expect(medianU(v)).toBe(5_400_000);
  });
});

describe("day price per cloud", () => {
  test("needs at least 12 OK hourly readings", () => {
    expect(dayPriceU(hours(11, 4_500_000))).toBeNull();
    expect(dayPriceU(hours(12, 4_500_000))).toBe(4_500_000);
  });
  test("cent(floor(mean))", () => {
    // 12 x 5.56 and 12 x 5.61 -> mean 5.585 -> floor 5_585_000 -> cent 5.59
    const rs = [...hours(12, 5_560_000), ...hours(12, 5_610_000).map((x) => ({ ...x, fetched_at: x.fetched_at + 12 * 3600 }))];
    expect(dayPriceU(rs)).toBe(5_590_000);
    // 13 readings of 1.00 and one of 1.01 (14 total): mean 1.000714.. -> floor -> cent 1.00
    expect(dayPriceU([...hours(13, 1_000_000), r(13, 1_010_000)])).toBe(1_000_000);
  });
  test("failed readings do not count", () => {
    const rs = [...hours(11, 4_500_000), r(11, 0, "FETCH_FAILED"), r(12, 0, "NO_ROW")];
    expect(dayPriceU(rs)).toBeNull();
  });
  test("one reading per hour: a retry OK in the same hour replaces a failure, duplicates are dropped", () => {
    const rs = [r(0, 0, "FETCH_FAILED", 5), r(0, 4_500_000, "OK", 40), r(0, 9_990_000, "OK", 50), r(1, 4_500_000)];
    const h = hourly(rs, START);
    expect(h.length).toBe(2);
    expect(h[0]!.value_u).toBe(4_500_000);
  });
  test("readings outside the UTC day are ignored", () => {
    const rs = [...hours(12, 4_500_000), r(-1, 9_000_000), r(24, 9_000_000)];
    expect(hourly(rs, START).length).toBe(12);
    expect(dayPriceU(hourly(rs, START))).toBe(4_500_000);
  });
});

describe("daily fix", () => {
  const PANEL: CloudId[] = ["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"];
  const PRICES: Record<CloudId, number> = { verda: 5_560_000, nebius: 4_500_000, lambda: 4_590_000, coreweave: 8_070_000, civo: 2_990_000, hyperstack: 3_840_000 };
  const full = Object.fromEntries(PANEL.map((c) => [c, hours(24, PRICES[c])])) as Record<CloudId, HourReading[]>;

  test("six fresh clouds: FULL, values in panel order, even median", () => {
    const { fix } = computeDay(D, PANEL, full);
    expect(fix.values).toEqual(PANEL.map((c) => PRICES[c]));
    expect(fix.fresh).toBe(6);
    expect(fix.status).toBe("FULL");
    expect(fix.median_u).toBe(4_550_000);
    expect(fix.action).toBe("POST");
    expect(fix.day_id).toBe(dayIdOf(D));
  });

  test("status thresholds from the FRESH count", () => {
    expect(statusOf(6)).toBe("FULL");
    expect(statusOf(5)).toBe("FULL");
    expect(statusOf(4)).toBe("DEGRADED");
    expect(statusOf(3)).toBe("DEGRADED");
    expect(statusOf(2)).toBe("DEMO");
    expect(statusOf(0)).toBe("DEMO");
  });

  test("a missing cloud is HELD for 5 days with its last price, then OUT", () => {
    const days = dayRange("2026-12-06", "2026-12-13");
    const readings: Partial<Record<CloudId, HourReading[]>> = {};
    for (const c of PANEL) readings[c] = [];
    for (const d of days) {
      const s = Date.parse(`${d}T00:00:00Z`) / 1000;
      for (const c of PANEL) {
        if (c === "verda" && d !== "2026-12-06") continue; // verda reads only on day 1
        readings[c]!.push(...hours(24, PRICES[c], s));
      }
    }
    const { fixes } = computeDays(days, PANEL, readings);
    const verda = fixes.map((f) => f.clouds.find((c) => c.cloud === "verda")!);
    expect(verda.map((v) => v.carry)).toEqual(["FRESH", "HELD", "HELD", "HELD", "HELD", "HELD", "OUT", "OUT"]);
    expect(verda.map((v) => v.miss)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(verda[5]!.value_u).toBe(PRICES.verda);
    expect(verda[6]!.value_u).toBeNull();
    // held counts in the median but not in the status
    expect(fixes[1]!.values.length).toBe(6);
    expect(fixes[1]!.fresh).toBe(5);
    expect(fixes[1]!.held).toBe(1);
    expect(fixes[1]!.status).toBe("FULL");
    expect(fixes[6]!.values.length).toBe(5);
    expect(fixes[6]!.median_u).toBe(4_500_000); // 2.99, 3.84, 4.50, 4.59, 8.07
  });

  test("a cloud that comes back is FRESH again with miss reset", () => {
    const s1 = START;
    const s2 = START + 86_400;
    const s3 = START + 2 * 86_400;
    const readings = { nebius: [...hours(24, 4_500_000, s1), ...hours(24, 4_600_000, s3)] };
    const { fixes } = computeDays(dayRange("2026-12-06", "2026-12-08"), ["nebius"], readings);
    expect(fixes.map((f) => f.clouds[0]!.carry)).toEqual(["FRESH", "HELD", "FRESH"]);
    expect(fixes[2]!.clouds[0]!.value_u).toBe(4_600_000);
    expect(fixes[2]!.clouds[0]!.miss).toBe(0);
    expect(s2).toBeGreaterThan(s1);
  });

  test("a cloud never seen is OUT, not HELD", () => {
    const { fix } = computeDay(D, ["civo"], { civo: hours(5, 2_990_000) });
    expect(fix.clouds[0]!.carry).toBe("OUT");
    expect(fix.values).toEqual([]);
    expect(fix.median_u).toBeNull();
  });

  test("fewer than 3 fresh clouds: DEMO and the keeper carries instead of posting", () => {
    const readings = { verda: full.verda, nebius: full.nebius, lambda: hours(11, PRICES.lambda) };
    const { fix } = computeDay(D, PANEL, readings);
    expect(fix.fresh).toBe(2);
    expect(fix.status).toBe("DEMO");
    expect(fix.action).toBe("CARRY");
  });

  test("4 fresh + held: DEGRADED by fresh count even when 5 values are sent", () => {
    const day1 = computeDay(D, PANEL, full);
    const s2 = START + 86_400;
    const readings: Partial<Record<CloudId, HourReading[]>> = {};
    for (const c of ["verda", "nebius", "lambda", "coreweave"] as CloudId[]) readings[c] = hours(24, PRICES[c], s2);
    const { fix } = computeDay("2026-12-07", PANEL, readings, day1.carry);
    expect(fix.fresh).toBe(4);
    expect(fix.held).toBe(2);
    expect(fix.values.length).toBe(6);
    expect(fix.status).toBe("DEGRADED");
    // civo and hyperstack (values[4], values[5]) are HELD: the program sees the same fresh count
    expect(fix.held_mask).toBe(0b110000);
    expect(fix.values.length - heldCount(fix.held_mask)).toBe(fix.fresh);
    expect(statusOf(fix.values.length - heldCount(fix.held_mask))).toBe(fix.status);
  });

  test("held_mask lines up with values: OUT clouds take no slot", () => {
    const mask = heldMaskOf([
      { value_u: 1, carry: "FRESH" },
      { value_u: null, carry: "OUT" },
      { value_u: 2, carry: "HELD" },
      { value_u: 3, carry: "FRESH" },
      { value_u: 4, carry: "HELD" },
    ]);
    expect(mask).toBe(0b1010);
    expect(heldCount(mask)).toBe(2);
    expect(heldCount(0)).toBe(0);
    expect(heldCount(0xffff)).toBe(16);
    expect(computeDay(D, PANEL, full).fix.held_mask).toBe(0);
  });

  test("3 fresh + 2 held is DEGRADED, not FULL, on both sides", () => {
    const day1 = computeDay(D, PANEL, full);
    const readings: Partial<Record<CloudId, HourReading[]>> = {};
    for (const c of ["nebius", "coreweave", "hyperstack"] as CloudId[]) readings[c] = hours(24, PRICES[c], START + 86_400);
    const day2 = computeDay("2026-12-07", ["verda", "nebius", "coreweave", "civo", "hyperstack"], readings, day1.carry);
    expect(day2.fix.values.length).toBe(5);
    expect(day2.fix.held_mask).toBe(0b01001);
    expect(day2.fix.fresh).toBe(3);
    expect(day2.fix.status).toBe("DEGRADED");
  });

  test("bad day strings throw", () => {
    expect(() => dayIdOf("2026-13-01")).toThrow();
    expect(() => dayIdOf("Dec 6")).toThrow();
    // impossible calendar dates are refused, not rolled over to the next month
    expect(() => dayIdOf("2026-02-30")).toThrow();
    expect(() => dayIdOf("2026-04-31")).toThrow();
    expect(() => dayIdOf("2025-02-29")).toThrow();
    expect(dayIdOf("2028-02-29")).toBe(dayIdOf("2028-03-01") - 1);
  });
});
