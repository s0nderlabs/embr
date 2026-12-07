// Activity wording shared by the live relay (live/ingest.ts) and the mock engine, so the two never drift.
import { incomeRate, isOwnPrice } from "@embr/client/src/intents";
export { isOwnPrice, OWN_PRICE_TRIGGER } from "@embr/client/src/intents";

/** Plain words for an unstream: the payouts already received go back to the vault from the wallet. */
export function unstreamSummary(hours: string, label: string, repaid: string, money: (x: string) => string): string {
  return BigInt(repaid) > 0n
    ? `Ended the daily lock on ${hours} of ${label} and paid back the ${money(repaid)} it had paid you`
    : `Ended the daily lock on ${hours} of ${label}`;
}


interface IntentWords {
  side: string;
  triggerKind: string;
  triggerValue: string | bigint;
  maxPrice: string | bigint;
}

/** A rate in words: a Long's price is its cost; a Short's income is the cap minus its token price
 *  (never the token price itself). */
function rateWords(side: string, price: bigint, cap: bigint | undefined, money: (x: string) => string, bound: "" | "at most " | "at least "): string {
  if (side === "long") return `a cost of ${bound}${money(String(price))} an hour`;
  const r = cap === undefined ? 0n : incomeRate(cap, price);
  return r > 0n ? `an income of ${bound === "at most " ? "at least " : bound}${money(String(r))} an hour` : "an income";
}

/** An intent in plain words. An own-price intent (a trigger that can never hold it back) reads as a
 *  waiting lock: it fires after the next daily price, once someone sells at or under its price. */
export function intentSummary(it: IntentWords, hours: string, label: string, cap: bigint | undefined, money: (x: string) => string): string {
  const what = `${rateWords(it.side, BigInt(it.maxPrice), cap, money, "at most ")} on ${hours} of ${label}`;
  if (isOwnPrice(it)) return `Waiting to lock ${what}, from the next daily price once someone sells at that price`;
  return `If the price goes ${it.triggerKind} ${money(String(it.triggerValue))}, lock ${what}`;
}

/** The close of an intent; own-price intents read as a waiting lock, the rest as an "If...".
 *  `fill` (executed only): what was locked; without a fill price the row names the hours only. */
export function intentClosedSummary(
  kind: "executed" | "cancelled" | "expired",
  ownPrice: boolean,
  label: string,
  money: (x: string) => string,
  fill?: { hours: string; side: string; price?: string; daily: boolean; cap: bigint | undefined },
): string {
  const name = ownPrice ? "waiting lock" : '"If..."';
  if (kind === "executed") {
    const head = ownPrice ? "Your price filled" : '"If..." filled';
    if (!fill) return `${head} on ${label}`;
    const what = fill.price === undefined ? fill.hours : `${rateWords(fill.side, BigInt(fill.price), fill.cap, money, "")} on ${fill.hours}`;
    return `${head}: locked ${what} of ${label}${fill.daily ? ", paid daily" : ""}`;
  }
  if (kind === "cancelled") return `Cancelled ${ownPrice ? "a" : "an"} ${name} on ${label}, escrow refunded`;
  return `${ownPrice ? "A" : "An"} ${name} on ${label} expired, escrow refunded`;
}

/** A Pro limit order in plain words (live relay and mock). Hours and money are already formatted.
 *  A buy names the hours it took at once (measured on the wallet). A sell names the money that
 *  came in at once: the hours it sold cannot be told apart from the hours it set aside to rest. */
export function orderPlacedSummary(
  way: "buy" | "sell",
  L: string,
  q: string,
  price: string,
  label: string,
  now: { filled: string; filledAtoms: bigint; qAtoms: bigint } | { usdIn: string | null },
): string {
  const head = `${way === "buy" ? "a buy" : "a sell"} order for ${q} ${L} of ${label} at ${price}`;
  if ("usdIn" in now) {
    return now.usdIn ? `Placed ${head}: ${now.usdIn} came in at once, any hours left wait in the order book` : `Placed ${head}, waiting in the order book`;
  }
  if (now.filledAtoms <= 0n) return `Placed ${head}, waiting in the order book`;
  if (now.filledAtoms >= now.qAtoms) return `Bought ${q} ${L} of ${label} with a limit order at ${price}`;
  return `Placed ${head}: ${now.filled} bought at once, the rest waits in the order book`;
}

/** A cancel or a withdraw, with what came back ("$83.00 back", "5 GPU-hours Long back"). */
export function orderClosedSummary(kind: "order_cancelled" | "fills_withdrawn", label: string, usdBack: string | null, baseBack: string | null): string {
  const parts = [usdBack, baseBack].filter(Boolean).map((x) => `${x} back`).join(" and ");
  const head = kind === "order_cancelled" ? `Cancelled an order on ${label}` : `Moved what your order filled on ${label} to your wallet`;
  return parts ? `${head}: ${parts}` : head;
}

/** |x| of a signed micro-dollar string. */
export const absMicro = (x: string): string => (BigInt(x) < 0n ? -BigInt(x) : BigInt(x)).toString();
