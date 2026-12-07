// Plain meaning of an intent and of a Short's price: the API's activity text uses these, and the web
// app should too (apps/web/src/chip/model.ts rateOf is the same income rule).
import { P_MAX, P_MIN } from "./math";

/** "Lock at my own price": send this trigger with triggerKind "above". The program refuses 0 (a
 *  trigger must be above 0 and on the $0.01 tick), and every posted price is at least P_MIN ($0.10),
 *  so "above $0.01" is always true. The intent then waits only for the next daily price and a
 *  seller at or under its max price. */
export const OWN_PRICE_TRIGGER = 10_000n;

/** True when the trigger can never hold the intent back (the program fires ABOVE on value >= trigger,
 *  BELOW on value <= trigger, and every posted price is in [P_MIN, P_MAX]): "above" P_MIN or less,
 *  or "below" P_MAX or more. */
export function isOwnPrice(it: { triggerKind: string; triggerValue: string | bigint }): boolean {
  const v = BigInt(it.triggerValue);
  return it.triggerKind === "above" ? v <= P_MIN : v >= P_MAX;
}

/** The hourly income a Short at `tokenPrice` locks: the cap minus that price (0 when it is not
 *  below the cap). Never show a Short's token price as its income (found Dec 6, fixed Dec 7). */
export function incomeRate(cap: string | bigint, tokenPrice: string | bigint): bigint {
  const r = BigInt(cap) - BigInt(tokenPrice);
  return r > 0n ? r : 0n;
}
