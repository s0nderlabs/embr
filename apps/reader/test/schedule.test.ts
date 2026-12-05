import { describe, expect, test } from "bun:test";
import { dailyAt, dailyDue, hourlyDue, hourStart, pickMinute, plannedAt, sleepMs, standbyDeadline } from "../src/schedule";

const T = (iso: string) => Date.parse(iso) / 1000;
const D6 = T("2026-12-06T00:00:00Z") / 86_400; // day id of 2026-12-06

describe("hourly schedule", () => {
  test("pickMinute stays in 1..30 over the whole rng range", () => {
    expect(pickMinute(() => 0)).toBe(1);
    expect(pickMinute(() => 0.999999)).toBe(30);
    const seen = new Set<number>();
    for (let i = 0; i < 3000; i++) {
      const m = pickMinute();
      expect(m).toBeGreaterThanOrEqual(1);
      expect(m).toBeLessThanOrEqual(30);
      seen.add(m);
    }
    expect(seen.size).toBe(30);
  });

  test("due at the planned minute, at once on a late start, never twice", () => {
    const h = T("2026-12-06T07:00:00Z");
    expect(hourStart(h + 1234)).toBe(h);
    expect(hourlyDue(h + 60, false, 17)).toBe(plannedAt(h, 17));
    expect(hourlyDue(h + 45 * 60, false, 17)).toBe(h + 45 * 60); // restarted after the minute: now
    expect(hourlyDue(h + 10, true, 17)).toBeNull();
  });
});

describe("daily schedule", () => {
  test("00:30 job for yesterday, once", () => {
    expect(dailyAt(D6 + 1)).toBe(T("2026-12-07T00:30:00Z"));
    expect(dailyDue(T("2026-12-07T00:29:59Z"), D6 - 1)).toBeNull();
    expect(dailyDue(T("2026-12-07T00:30:00Z"), D6 - 1)).toBe(D6);
    expect(dailyDue(T("2026-12-07T13:00:00Z"), D6 - 1)).toBe(D6); // late start still runs
    expect(dailyDue(T("2026-12-07T13:00:00Z"), D6)).toBeNull(); // done
    expect(dailyDue(T("2026-12-07T00:31:00Z"), null)).toBe(D6);
  });
  test("standby deadline is 01:30 UTC after the day", () => {
    expect(standbyDeadline(D6)).toBe(T("2026-12-07T01:30:00Z"));
  });
  test("sleepMs is clamped", () => {
    expect(sleepMs(100, 90)).toBe(0);
    expect(sleepMs(100, 105)).toBe(5000);
    expect(sleepMs(100, 10_000)).toBe(30_000);
  });
});
