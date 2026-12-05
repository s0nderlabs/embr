import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GPUS, type CloudId, type GpuId, type ParseResult } from "@embr/sources";
import { liveState, writeLive } from "../src/live";
import { Store, toLine } from "../src/store";

const dir = mkdtempSync(join(tmpdir(), "embr-live-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const DAY0 = 20_793 * 86_400; // 2026-12-06 00:00 UTC

function result(v: Partial<Record<GpuId, number>>): ParseResult {
  const r = {} as ParseResult;
  for (const g of GPUS) r[g] = v[g] ? { state: "OK", value_u: v[g]!, reason: "" } : { state: "NO_ROW", value_u: 0, reason: "x" };
  return r;
}

function add(store: Store, cloud: CloudId, at: number, v: Partial<Record<GpuId, number>>) {
  store.append(
    toLine({ cloud, url: `https://x/${cloud}`, fetched_at: at, http_status: 200, bytes: 1, sha256: "00".repeat(32), error: null }, result(v), "live"),
  );
}

describe("liveState", () => {
  test("median of per-cloud means so far, hours counted, file written", () => {
    const store = new Store(dir);
    // hour 0: three clouds; hour 1: verda again (mean 2.00 and 2.10 -> 2.05)
    add(store, "verda", DAY0 + 600, { H100: 2_000_000 });
    add(store, "nebius", DAY0 + 610, { H100: 3_000_000, H200: 4_000_000 });
    add(store, "lambda", DAY0 + 620, { H100: 2_500_000 });
    add(store, "verda", DAY0 + 3_600 + 60, { H100: 2_100_000 });
    // a read from yesterday is ignored
    add(store, "coreweave", DAY0 - 100, { H100: 9_000_000 });
    const s = liveState(store, DAY0 + 7_000);
    expect(s.day).toBe("2026-12-06");
    expect(s.H100).toEqual({ provisional: "2500000", readsSoFar: 2, clouds: 3 });
    expect(s.H200).toEqual({ provisional: "4000000", readsSoFar: 2, clouds: 1 });
    expect(s.B200).toEqual({ provisional: null, readsSoFar: 2, clouds: 0 });
    const f = join(dir, "out", "live.json");
    writeLive(store, f, DAY0 + 7_000);
    const j = JSON.parse(readFileSync(f, "utf8"));
    // the API reads exactly these two fields per GPU
    expect(j.H100.provisional).toBe("2500000");
    expect(j.H100.readsSoFar).toBe(2);
  });

  test("no path: nothing written", () => {
    expect(writeLive(new Store(dir), null)).toBeNull();
  });
});
