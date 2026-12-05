import { describe, expect, test } from "bun:test";
import { dayId, extract, gpuIdBytes, hexToNums, writeFailure } from "./fix";

const row = (instance_type: string, model: string, price: string, n: number, currency = "usd") => ({
  instance_type, model, name: `${model} x${n}`, currency, price_per_hour: price, gpu: { number_of_gpus: n },
});
const page = (rows: unknown[]) => JSON.stringify(rows);

describe("extract (Verda rule from packages/sources, docs/METHOD.md)", () => {
  const rows = [
    row("8H100.80S.176V", "H100", "44.50", 8),
    row("1H100.80S.30V", "H100", "5.60", 1),
    row("2H100.80S.80V", "H100", "11.22", 2),
    row("1H200.141S.44V", "H200", "7.402", 1),
    row("CPU.4V.16G", "CPU Node", "0.048", 0),
  ];

  test("takes the 8-GPU row when there is one, per GPU, cent half up", () => {
    // 44.50 / 8 = 5.5625 -> $5.56 (the 1x and 2x rows are ignored, even though they differ)
    const e = extract("https://x", page(rows), "H100");
    expect(e.micro).toBe(5_560_000);
    expect(e.rows).toBe(1);
    expect(e.evidence).toMatch(/^[0-9a-f]{64}$/);
    expect(extract("https://x", page([...rows].reverse()), "H100").evidence).toBe(e.evidence);
  });

  test("falls back to the 1-GPU row", () => {
    expect(extract("https://x", page(rows), "H200").micro).toBe(7_400_000);
  });

  test("refuses non-usd rows, disagreeing rows, unknown or missing GPUs", () => {
    expect(() => extract("https://x", page([row("1H100", "H100", "5.60", 1, "eur")]), "H100")).toThrow();
    expect(() => extract("https://x", page([row("8a", "H100", "44.50", 8), row("8b", "H100", "48.00", 8)]), "H100")).toThrow();
    expect(() => extract("https://x", page(rows), "B200")).toThrow();
    expect(() => extract("https://x", page(rows), "A100")).toThrow();
    expect(() => extract("https://x", "<html>parked</html>", "H100")).toThrow();
  });

  test("model must match exactly (confidential B200 CC rows excluded)", () => {
    expect(() => extract("https://x", page([row("8B200CC", "B200 CC", "40.00", 8)]), "B200")).toThrow();
  });
});

describe("writeFailure: a write that did not land fails the run", () => {
  test("success", () => {
    expect(writeFailure({ txStatus: 2, receiverContractExecutionStatus: 0 })).toBeNull();
    expect(writeFailure({ txStatus: 2 })).toBeNull();
  });
  test("fatal, aborted, reverted, error message", () => {
    expect(writeFailure({ txStatus: 0, receiverContractExecutionStatus: 1 })).toContain("FATAL");
    expect(writeFailure({ txStatus: 1 })).toContain("ABORTED");
    expect(writeFailure({ txStatus: 2, receiverContractExecutionStatus: 1 })).toContain("REVERTED");
    expect(writeFailure({ txStatus: 2, receiverContractExecutionStatus: 0, errorMessage: "boom" })).toContain("boom");
  });
});

describe("fix helpers", () => {
  test("gpuIdBytes pads to 8", () => {
    expect(gpuIdBytes("H100SXM")).toEqual([72, 49, 48, 48, 83, 88, 77, 0]);
  });
  test("hexToNums and dayId", () => {
    expect(hexToNums("00ff10")).toEqual([0, 255, 16]);
    expect(dayId(Date.UTC(2026, 11, 5, 15), -1)).toBe(20_791);
  });
});
