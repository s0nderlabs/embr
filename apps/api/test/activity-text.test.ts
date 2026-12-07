import { describe, expect, test } from "bun:test";
import { usd } from "@embr/client/src/format";
import { intentClosedSummary, intentSummary, isOwnPrice, OWN_PRICE_TRIGGER } from "../src/activity-text";

const L = "H200 Jan 2027";
describe("intent wording", () => {
  test("an always-true trigger (above $0.01) is a lock at my own price", () => {
    expect(OWN_PRICE_TRIGGER).toBe(10_000n);
    expect(isOwnPrice({ triggerKind: "above", triggerValue: "10000" })).toBe(true);
    expect(isOwnPrice({ triggerKind: "above", triggerValue: "4800000" })).toBe(false);
    expect(isOwnPrice({ triggerKind: "below", triggerValue: "10000" })).toBe(false);
    expect(isOwnPrice({ triggerKind: "above", triggerValue: "100000" })).toBe(true); // P_MIN: still always (fires on >=)
    expect(isOwnPrice({ triggerKind: "above", triggerValue: "110000" })).toBe(false);
    expect(isOwnPrice({ triggerKind: "below", triggerValue: "1000000000" })).toBe(true); // P_MAX: always
    const long = { side: "long", triggerKind: "above", triggerValue: "10000", maxPrice: "5420000" };
    expect(intentSummary(long, "100 GPU-hours", L, 10_800_000n, usd)).toBe(
      "Waiting to lock a cost of at most $5.42 an hour on 100 GPU-hours of H200 Jan 2027, from the next daily price once someone sells at that price",
    );
  });
  test("a Short reads as the income it locks (cap - token price), never the token price", () => {
    const short = { side: "short", triggerKind: "above", triggerValue: "10000", maxPrice: "4200000" };
    expect(intentSummary(short, "2 GPU-hours", L, 7_950_000n, usd)).toBe(
      "Waiting to lock an income of at least $3.75 an hour on 2 GPU-hours of H200 Jan 2027, from the next daily price once someone sells at that price",
    );
    expect(intentClosedSummary("executed", true, L, usd, { hours: "2 GPU-hours", side: "short", price: "3890000", daily: true, cap: 7_950_000n })).toBe(
      "Your price filled: locked an income of $4.06 an hour on 2 GPU-hours of H200 Jan 2027, paid daily",
    );
  });
  test("a real trigger keeps the If wording; closes name the kind", () => {
    const rule = { side: "long", triggerKind: "below", triggerValue: "4400000", maxPrice: "4500000" };
    expect(intentSummary(rule, "50 GPU-hours", L, 10_800_000n, usd)).toBe(
      "If the price goes below $4.40, lock a cost of at most $4.50 an hour on 50 GPU-hours of H200 Jan 2027",
    );
    expect(intentClosedSummary("cancelled", true, L, usd)).toBe("Cancelled a waiting lock on H200 Jan 2027, escrow refunded");
    expect(intentClosedSummary("expired", false, L, usd)).toBe('An "If..." on H200 Jan 2027 expired, escrow refunded');
  });
});
