// A wallet's own Phoenix limit orders read from real devnet transactions (Dec 7 live test, wallet
// Aibtzf5d...): 60 h at $4.15 with 40 on offer (40 taken at once, 20 rest), its cancel, 5 h resting
// at $4.10, and the withdraw after a seller filled it.
import { describe, expect, test } from "bun:test";
import { orderActions } from "../src/live/fills";
import { orderClosedSummary, orderPlacedSummary } from "../src/activity-text";
import { loadTx } from "./live.helpers";

const W = "Aibtzf5dnFVLGjy7W1rxmZ85fq8GELGmcodmvgFf2utK";
const MKT = "hLed7pnGF51dnhcrXsydK9XmSp6KisEEmeuSMvVTGHX";

describe("limit orders from real transactions", () => {
  test("take and rest: the order, what came in at once and what left the wallet", () => {
    const [a] = orderActions(loadTx("tx-limit-take-rest"));
    expect(a).toMatchObject({ market: MKT, trader: W, cancelled: false, withdrew: false });
    expect(a!.placed).toEqual({ way: "buy", priceInTicks: 415n, numBaseLots: 6000n });
    expect(a!.baseDelta).toBe(40_000_000n); // 40 GPU-hours to the wallet at once
    expect(a!.quoteDelta).toBe(-249_000_000n); // $166 for the 40 + $83 held for the 20 that rest
  });
  test("cancel (+ withdraw in the same tx) gives the escrow back", () => {
    const [a] = orderActions(loadTx("tx-limit-cancel"));
    expect(a).toMatchObject({ trader: W, cancelled: true, withdrew: true, baseDelta: 0n, quoteDelta: 83_000_000n });
    expect(a!.placed).toBeUndefined();
  });
  test("a resting order only sets money aside", () => {
    const [a] = orderActions(loadTx("tx-limit-rest"));
    expect(a!.placed).toEqual({ way: "buy", priceInTicks: 410n, numBaseLots: 500n });
    expect(a).toMatchObject({ baseDelta: 0n, quoteDelta: -20_500_000n });
  });
  test("withdraw moves the filled hours to the wallet", () => {
    const [a] = orderActions(loadTx("tx-limit-withdraw"));
    expect(a).toMatchObject({ withdrew: true, cancelled: false, baseDelta: 5_000_000n, quoteDelta: 0n });
  });
  test("swaps and other programs are not limit orders", () => {
    expect(orderActions(loadTx("tx-user-buy"))).toEqual([]);
  });
});

describe("limit order wording", () => {
  const L = "H100 demo Jun 2027";
  test("a buy: waiting, filled at once, or partly", () => {
    expect(orderPlacedSummary("buy", "Long", "5 GPU-hours", "$4.10", L, { filled: "0 GPU-hours", filledAtoms: 0n, qAtoms: 5n })).toBe(
      "Placed a buy order for 5 GPU-hours Long of H100 demo Jun 2027 at $4.10, waiting in the order book",
    );
    expect(orderPlacedSummary("buy", "Long", "60 GPU-hours", "$4.15", L, { filled: "40 GPU-hours", filledAtoms: 40n, qAtoms: 60n })).toBe(
      "Placed a buy order for 60 GPU-hours Long of H100 demo Jun 2027 at $4.15: 40 GPU-hours bought at once, the rest waits in the order book",
    );
    expect(orderPlacedSummary("buy", "Long", "10 GPU-hours", "$4.15", L, { filled: "10 GPU-hours", filledAtoms: 10n, qAtoms: 10n })).toBe(
      "Bought 10 GPU-hours Long of H100 demo Jun 2027 with a limit order at $4.15",
    );
  });
  test("a sell names the money that came in, never a guessed hour count", () => {
    expect(orderPlacedSummary("sell", "Short", "10 GPU-hours", "$3.00", L, { usdIn: "$32.00" })).toBe(
      "Placed a sell order for 10 GPU-hours Short of H100 demo Jun 2027 at $3.00: $32.00 came in at once, any hours left wait in the order book",
    );
    expect(orderPlacedSummary("sell", "Short", "10 GPU-hours", "$5.00", L, { usdIn: null })).toBe(
      "Placed a sell order for 10 GPU-hours Short of H100 demo Jun 2027 at $5.00, waiting in the order book",
    );
  });
  test("cancel and withdraw say what came back", () => {
    expect(orderClosedSummary("order_cancelled", L, "$83.00", null)).toBe("Cancelled an order on H100 demo Jun 2027: $83.00 back");
    expect(orderClosedSummary("fills_withdrawn", L, null, "5 GPU-hours Long")).toBe("Moved what your order filled on H100 demo Jun 2027 to your wallet: 5 GPU-hours Long back");
    expect(orderClosedSummary("order_cancelled", L, "$1.00", "2 GPU-hours Long")).toBe("Cancelled an order on H100 demo Jun 2027: $1.00 back and 2 GPU-hours Long back");
  });
});
