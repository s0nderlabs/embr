// The agent's trading rules, mirrored from the program (docs/DESIGN.md sections 4 and 5) so the
// server refuses early with the same answer the chain would give. The on-chain checks in
// agent_trade / request_approval stay the real guard; nothing here widens them.
import { P_MAX, TICK, TRADE_LOT, U, MAX_Q } from "@embr/client/src/math";

/** Top two bits of a Position nonce: 10 = agent_trade, 11 = approval (DESIGN 4, "Position nonces"). */
export const AGENT_TRADE_NONCES = 1n << 63n;
export const APPROVAL_NONCES = 3n << 62n;
const LOW_62 = (1n << 62n) - 1n;
export const SECS_PER_DAY = 86_400;

export function agentTradeNonce(n: bigint): bigint {
  if (n < 0n || n > LOW_62) throw new RangeError("nonce body must fit in 62 bits");
  return AGENT_TRADE_NONCES | n;
}
export function approvalNonce(n: bigint): bigint {
  if (n < 0n || n > LOW_62) throw new RangeError("nonce body must fit in 62 bits");
  return APPROVAL_NONCES | n;
}
/** Who picked a Position nonce: "agent" (10), "approval" (11) or "owner" (top bit clear). */
export function nonceOrigin(nonce: bigint): "owner" | "agent" | "approval" | "unknown" {
  const top = nonce >> 62n;
  if (top === 2n) return "agent";
  if (top === 3n) return "approval";
  if (top <= 1n) return "owner";
  return "unknown";
}

/** ceil(max_price * q / U): the most a buy of q at max_price can take from the escrow. */
export const costOf = (maxPrice: bigint, q: bigint): bigint => (maxPrice * q + U - 1n) / U;

export type RuleError = "ZeroAmount" | "AmountTooLarge" | "NotTradeLot" | "ValueOffTick" | "ValueOutOfRange" | "BadSide";

/** The side and q half of check_trade: runs before any RPC so a bad amount gets its own error. */
export function checkTradeAmount(side: string, q: bigint): RuleError | null {
  if (side !== "long" && side !== "short") return "BadSide";
  if (q <= 0n) return "ZeroAmount";
  if (q > MAX_Q) return "AmountTooLarge";
  if (q % TRADE_LOT !== 0n) return "NotTradeLot";
  return null;
}

/** Same checks as the program's check_trade (side, q, max_price). */
export function checkTradeTerms(side: string, q: bigint, maxPrice: bigint): RuleError | null {
  const bad = checkTradeAmount(side, q);
  if (bad) return bad;
  if (maxPrice % TICK !== 0n) return "ValueOffTick";
  if (maxPrice <= 0n || maxPrice > P_MAX) return "ValueOutOfRange";
  return null;
}

/** Round a price up to the next TICK ($0.01). */
export const ceilTick = (p: bigint): bigint => ((p + TICK - 1n) / TICK) * TICK;

/** The allowance fields the rules read (decoded AgentAllowance). */
export interface PocketState {
  budget: bigint;
  spent: bigint;
  escrow: bigint;
  capPerTrade: bigint;
  tradesPerDay: number;
  tradesToday: number;
  dayStartTs: bigint | number;
  endTs: bigint | number;
}

/** trades_today as the program sees it at `now` (the counter rolls at the next UTC day). */
export function tradesTodayAt(p: PocketState, now: number): number {
  return now >= Number(p.dayStartTs) + SECS_PER_DAY ? 0 : p.tradesToday;
}

export type Decision =
  | { kind: "trade"; cost: bigint }
  | { kind: "approval"; cost: bigint; reason: "CapExceeded" | "TradesPerDayExceeded" }
  | { kind: "refuse"; cost: bigint; reason: "AllowanceExpired" | "EscrowShort" | "MonthFinal" };

/**
 * What to do with a buy of cost `cost` (ceil(max_price * q / U)) at `now`, in the program's order:
 * agent_trade refuses an ended pocket, then too many trades today, then cost above the cap, then
 * cost above the escrow. Instead of failing on the two cap rules we ask the owner (request_approval
 * needs only a live pocket, an open month and cost <= escrow). An escrow shortfall cannot be
 * approved either, so it is refused.
 */
export function decide(p: PocketState, now: number, cost: bigint, monthFinal: boolean): Decision {
  if (now >= Number(p.endTs)) return { kind: "refuse", cost, reason: "AllowanceExpired" };
  if (monthFinal) return { kind: "refuse", cost, reason: "MonthFinal" };
  if (cost > p.escrow) return { kind: "refuse", cost, reason: "EscrowShort" };
  if (tradesTodayAt(p, now) >= p.tradesPerDay) return { kind: "approval", cost, reason: "TradesPerDayExceeded" };
  if (cost > p.capPerTrade) return { kind: "approval", cost, reason: "CapExceeded" };
  return { kind: "trade", cost };
}

/** Approval expiry: now + ttl, but never past the pocket's end (approve_trade needs a live pocket). */
export function approvalExpiry(now: number, ttlSecs: number, endTs: bigint | number): number {
  return Math.min(now + Math.max(60, ttlSecs), Number(endTs));
}
