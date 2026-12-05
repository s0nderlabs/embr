import { describe, expect, test } from "bun:test";
import { math } from "@embr/client";
import { dueDays, loadSeed, mintSeed, monthLabel, seedFor, today, wantedMonths } from "../src/demo";
import { marketSeed } from "../src/markets";

const seed = loadSeed("H100");
const OCT1 = math.daysFromCivil(2026, 10, 1);

describe("seed replay", () => {
  test("demo Oct 1 replays seed Oct 1, then day by day", () => {
    expect(seedFor(seed, OCT1, OCT1).day).toBe("2026-10-01");
    expect(seedFor(seed, OCT1, OCT1).value_u).toBe(3_820_000);
    expect(seedFor(seed, OCT1, OCT1 + 1).day).toBe("2026-10-02");
    expect(seedFor(seed, OCT1, OCT1 + 49).day).toBe("2026-11-19");
  });
  test("wraps around after the seed ends", () => {
    expect(seedFor(seed, OCT1, OCT1 + 50).day).toBe("2026-10-01");
    expect(seedFor(seed, OCT1, OCT1 + 51).day).toBe("2026-10-02");
  });
  test("every replayed record is a valid post_fix (on tick, in range, mask within n)", () => {
    for (let d = OCT1; d < OCT1 + 120; d++) {
      const p = seedFor(seed, OCT1, d);
      const v = math.fixValue(p.values);
      expect(Number(v.value)).toBe(p.value_u);
      expect(p.held_mask >> p.values.length).toBe(0);
      expect(p.evidence_hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe("demo clock", () => {
  const gi = { epochTs: 1_000_000, epochDay: OCT1, daySecs: 600, nextDay: OCT1, firstDay: OCT1, hasFirst: 0 };
  test("nothing is due before the first day ends", () => {
    expect(dueDays(gi, 999_000)).toEqual([]);
    expect(dueDays(gi, 1_000_599)).toEqual([]);
    expect(dueDays(gi, 1_000_600)).toEqual([OCT1]);
  });
  test("catches up several ended days, oldest first, capped", () => {
    expect(dueDays(gi, 1_000_000 + 600 * 3 + 5)).toEqual([OCT1, OCT1 + 1, OCT1 + 2]);
    expect(dueDays(gi, 1_000_000 + 600 * 30, 4)).toEqual([OCT1, OCT1 + 1, OCT1 + 2, OCT1 + 3]);
    expect(dueDays({ ...gi, nextDay: OCT1 + 2 }, 1_000_000 + 600 * 3)).toEqual([OCT1 + 2]);
  });
  test("today on the demo clock", () => {
    expect(today(gi, 999_999)).toBe(null);
    expect(today(gi, 1_000_000)).toBe(OCT1);
    expect(today(gi, 1_000_000 + 600 * 31)).toBe(math.daysFromCivil(2026, 11, 1));
  });
  test("wanted months: none before the first fix, then October, then November in the last 3 days", () => {
    const oct = math.monthIndex(2026, 10);
    expect(wantedMonths(gi, 1_000_700, 3)).toEqual([]);
    const posted = { ...gi, hasFirst: 1, nextDay: OCT1 + 1 };
    expect(wantedMonths(posted, 1_000_700, 3)).toEqual([oct]);
    expect(wantedMonths(posted, 1_000_000 + 600 * 27, 3)).toEqual([oct]); // Oct 28: 4 days left
    expect(wantedMonths(posted, 1_000_000 + 600 * 28, 3)).toEqual([oct, oct + 1]); // Oct 29
    expect(wantedMonths(posted, 1_000_000 + 600 * 31, 3)).toEqual([oct + 1]); // Nov 1
  });
  test("labels and seeds fit createAccountWithSeed (<= 32 bytes)", () => {
    const m = math.monthIndex(2026, 10);
    expect(monthLabel(m)).toBe("2026-10");
    for (const s of [mintSeed("dH100", m, "L"), marketSeed("dH100", m, "S")]) expect(new TextEncoder().encode(s).length <= 32).toBe(true);
  });
});
