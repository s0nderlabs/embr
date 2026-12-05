import { describe, expect, test } from "bun:test";
import {
  AGENT_TRADE_NONCES,
  APPROVAL_NONCES,
  agentTradeNonce,
  approvalExpiry,
  approvalNonce,
  ceilTick,
  checkTradeTerms,
  costOf,
  decide,
  nonceOrigin,
  tradesTodayAt,
  type PocketState,
} from "../src/rules";

const pocket = (o: Partial<PocketState> = {}): PocketState => ({
  budget: 20_000_000n, spent: 0n, escrow: 20_000_000n, capPerTrade: 5_000_000n, tradesPerDay: 2, tradesToday: 0,
  dayStartTs: 1_796_428_800, endTs: 1_796_663_386, ...o,
});
const NOW = 1_796_490_638;

describe("nonce spaces (DESIGN 4)", () => {
  test("agent trade nonces carry top bits 10, approvals 11", () => {
    const a = agentTradeNonce(12345n);
    const p = approvalNonce(12345n);
    expect(a >> 62n).toBe(2n);
    expect(p >> 62n).toBe(3n);
    expect(a & ~AGENT_TRADE_NONCES).toBe(12345n);
    expect(p & ~APPROVAL_NONCES).toBe(12345n);
    expect(AGENT_TRADE_NONCES).toBe(1n << 63n);
    expect(APPROVAL_NONCES).toBe(3n << 62n);
    expect(a < 1n << 64n && p < 1n << 64n).toBe(true);
  });
  test("bodies above 62 bits are refused", () => {
    expect(() => agentTradeNonce(1n << 62n)).toThrow();
    expect(() => approvalNonce(-1n)).toThrow();
  });
  test("origin of a nonce", () => {
    expect(nonceOrigin(5n)).toBe("owner");
    expect(nonceOrigin(1n << 62n)).toBe("owner");
    expect(nonceOrigin(agentTradeNonce(7n))).toBe("agent");
    expect(nonceOrigin(approvalNonce(7n))).toBe("approval");
  });
});

describe("cost and terms", () => {
  test("cost = ceil(max_price * q / U)", () => {
    expect(costOf(3_950_000n, 2_000_000n)).toBe(7_900_000n);
    expect(costOf(3_950_000n, 100_000n)).toBe(395_000n);
    expect(costOf(3_950_001n, 10_000n)).toBe(39_501n); // rounds up
  });
  test("checkTradeTerms mirrors check_trade", () => {
    expect(checkTradeTerms("long", 1_000_000n, 3_950_000n)).toBeNull();
    expect(checkTradeTerms("up", 1_000_000n, 3_950_000n)).toBe("BadSide");
    expect(checkTradeTerms("long", 0n, 3_950_000n)).toBe("ZeroAmount");
    expect(checkTradeTerms("long", 5_000n, 3_950_000n)).toBe("NotTradeLot");
    expect(checkTradeTerms("long", 1_000_000n, 3_955_000n)).toBe("ValueOffTick");
    expect(checkTradeTerms("long", 1_000_000n, 0n)).toBe("ValueOutOfRange");
    expect(checkTradeTerms("long", 1_000_000n, 1_000_010_000n)).toBe("ValueOutOfRange");
    expect(checkTradeTerms("long", 1_000_000_010_000n, 3_950_000n)).toBe("AmountTooLarge");
  });
  test("ceilTick", () => {
    expect(ceilTick(3_949_100n)).toBe(3_950_000n);
    expect(ceilTick(3_950_000n)).toBe(3_950_000n);
  });
});

describe("decide (program order)", () => {
  test("within caps -> trade", () => expect(decide(pocket(), NOW, 395_000n, false)).toEqual({ kind: "trade", cost: 395_000n }));
  test("above cap -> approval", () => expect(decide(pocket(), NOW, 7_900_000n, false)).toEqual({ kind: "approval", cost: 7_900_000n, reason: "CapExceeded" }));
  test("trades per day used -> approval", () =>
    expect(decide(pocket({ tradesToday: 2 }), NOW, 395_000n, false)).toEqual({ kind: "approval", cost: 395_000n, reason: "TradesPerDayExceeded" }));
  test("counter rolls at the next UTC day", () => {
    const p = pocket({ tradesToday: 2, dayStartTs: NOW - 86_400 - 5 });
    expect(tradesTodayAt(p, NOW)).toBe(0);
    expect(decide(p, NOW, 395_000n, false).kind).toBe("trade");
  });
  test("above escrow -> refuse (cannot be approved either)", () =>
    expect(decide(pocket({ escrow: 1_000_000n }), NOW, 7_900_000n, false)).toEqual({ kind: "refuse", cost: 7_900_000n, reason: "EscrowShort" }));
  test("ended pocket -> refuse first", () =>
    expect(decide(pocket({ endTs: NOW }), NOW, 1n, false)).toEqual({ kind: "refuse", cost: 1n, reason: "AllowanceExpired" }));
  test("final month -> refuse", () => expect(decide(pocket(), NOW, 1n, true)).toEqual({ kind: "refuse", cost: 1n, reason: "MonthFinal" }));
  test("cost exactly at the cap is within it", () => expect(decide(pocket(), NOW, 5_000_000n, false).kind).toBe("trade"));
});

test("approval expiry never passes the pocket end", () => {
  expect(approvalExpiry(NOW, 86_400, NOW + 10 * 86_400)).toBe(NOW + 86_400);
  expect(approvalExpiry(NOW, 86_400, NOW + 3600)).toBe(NOW + 3600);
  expect(approvalExpiry(NOW, 0, NOW + 3600)).toBe(NOW + 60);
});
