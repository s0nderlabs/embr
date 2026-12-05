import { describe, expect, test } from "bun:test";
import { math } from "@embr/client";
import { chunk, pickClaims } from "../src/claims";

const band = math.bandFromSum5(5n * 4_590_000n);
let st = math.newSeries(31, band.floor, band.cap, 4_590_000n);
for (let i = 0; i < 3; i++) st = math.applyDay(st, 4_590_000n).series;

describe("pickClaims", () => {
  const q = 10_000_000n; // 10 tokens
  const owedLong = math.owed(st, "long", q);
  const owedShort = math.owed(st, "short", q);
  const ps = [
    { address: "A", side: 0, q, paid: owedLong, payee: "p", closed: false }, // nothing left
    { address: "B", side: 0, q, paid: owedLong - 5_000n, payee: "p", closed: false }, // half a cent: skip
    { address: "C", side: 1, q, paid: 0n, payee: "p", closed: false }, // the whole short vest
    { address: "D", side: 0, q, paid: owedLong - 20_000n, payee: "p", closed: false },
    { address: "E", side: 1, q, paid: 0n, payee: "p", closed: true },
  ];
  test("keeps claimable >= $0.01, largest first, skips closed", () => {
    const out = pickClaims(ps, st, 10_000n);
    expect(out.map((p) => p.address)).toEqual(["C", "D"]);
    expect(out[0]!.claimable).toBe(owedShort);
    expect(out[1]!.claimable).toBe(20_000n);
  });
  test("a final month cranks every open position (the claim closes it)", () => {
    let fin = st;
    while (fin.k < fin.n) fin = math.applyDay(fin, 4_590_000n).series;
    const paidAll = ps.map((p) => ({ ...p, paid: math.owed(fin, p.side, p.q) }));
    expect(pickClaims(paidAll, fin, 10_000n).map((p) => p.address).sort()).toEqual(["A", "B", "C", "D"]);
  });
  test("chunk", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
