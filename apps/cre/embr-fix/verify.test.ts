// verify.ts (what runs inside the CRE WASM) against @embr/sources (what the reader publishes):
// same canonical bytes, same panels, and every published evidence file recomputes to exactly its
// own values, held_mask, median and status. Tampered files are refused.
import { describe, expect, test } from "bun:test";
import {
  archivesPresent,
  buildEvidence,
  canonical,
  CLOUD_INFO,
  computeDays,
  dayRange,
  GPUS,
  hourReading,
  listArchive,
  loadPage,
  methodHash,
  PANELS as SOURCE_PANELS,
  safeParse,
  type CloudId,
  type GpuId,
  type HourReading,
} from "../../../packages/sources/src/index";
import { canonicalJson, gpuIdBytes, PANELS, sha256Hex, verifyEvidence, writeFailure } from "./verify";

const MH = methodHash();

describe("pinned constants", () => {
  test("panels equal @embr/sources PANELS", () => {
    for (const g of GPUS) expect([...PANELS[g]]).toEqual(SOURCE_PANELS[g]);
  });
  test("canonical encoder equals @embr/sources canonical", () => {
    const vals: unknown[] = [{ b: 1, a: [true, null, "xé\n\"\\"], c: { z: -0, y: "\u0001" } }, [], {}, "", 0, 9_007_199_254_740_991];
    for (const v of vals) expect(canonicalJson(v)).toBe(canonical(v));
    expect(() => canonicalJson(1.5)).toThrow();
  });
});

// Synthetic days: two clouds go HELD on day 2, one is OUT.
const H = 3600;
function synthetic(): Partial<Record<CloudId, HourReading[]>> {
  const out: Partial<Record<CloudId, HourReading[]>> = {};
  const d1 = Date.UTC(2026, 11, 6) / 1000;
  const plan: [CloudId, number, number][] = [
    ["verda", 24, 24],
    ["nebius", 24, 24],
    ["lambda", 24, 5],
    ["coreweave", 20, 11],
    ["civo", 0, 0],
    ["hyperstack", 24, 24],
  ];
  plan.forEach(([c, h1, h2], i) => {
    const rs: HourReading[] = [];
    for (const [start, hours] of [
      [d1, h1],
      [d1 + 86_400, h2],
    ] as const)
      for (let h = 0; h < hours; h++) {
        rs.push({ fetched_at: start + h * H + 300 + i, url: CLOUD_INFO[c].url, sha256: "cd".repeat(32), parser: CLOUD_INFO[c].parser.version, state: "OK", value_u: 2_500_000 + i * 70_000 + (h % 3) * 1_111 });
        if (h % 5 === 0) rs.push({ fetched_at: start + h * H + 900 + i, url: CLOUD_INFO[c].url, sha256: "ef".repeat(32), parser: CLOUD_INFO[c].parser.version, state: "OK", value_u: 9_990_000 });
      }
    out[c] = rs;
  });
  return out;
}

describe("recompute synthetic evidence", () => {
  const { fixes } = computeDays(["2026-12-06", "2026-12-07"], SOURCE_PANELS.H100, synthetic());
  const e1 = buildEvidence("H100", fixes[0]!);
  const e2 = buildEvidence("H100", fixes[1]!);

  test("matches, with HELD values proven by the previous file", () => {
    const v = verifyEvidence(e2.text, { gpu: "H100", day: "2026-12-07", methodHash: MH }, e1.text);
    expect(v.values).toEqual(fixes[1]!.values);
    expect(v.held_mask).toBe(fixes[1]!.held_mask);
    expect(v.held_mask).not.toBe(0);
    expect(v.median_u).toBe(fixes[1]!.median_u);
    expect(v.status).toBe(fixes[1]!.status);
    expect(v.evidence_hash).toBe(e2.evidence_hash);
    expect(v.holds).toBe("prev");
    // without the previous file the holds are read from the file itself
    expect(verifyEvidence(e2.text, { gpu: "H100", day: "2026-12-07" }).holds).toBe("file");
  });

  test("refuses tampering", () => {
    const o = JSON.parse(e2.text);
    const bad = (mut: (x: any) => void) => {
      const x = JSON.parse(e2.text);
      mut(x);
      return canonical(x);
    };
    const exp = { gpu: "H100" as GpuId, day: "2026-12-07", methodHash: MH };
    expect(() => verifyEvidence(bad((x) => (x.values[0] += 10_000)), exp, e1.text)).toThrow(/values/);
    expect(() => verifyEvidence(bad((x) => (x.median_u += 10_000)), exp, e1.text)).toThrow(/median/);
    expect(() => verifyEvidence(bad((x) => (x.clouds[0].readings[3].value_u += 2_400_000)), exp, e1.text)).toThrow(/verda/);
    expect(() => verifyEvidence(bad((x) => (x.status = "FULL")), exp, e1.text)).toThrow();
    expect(() => verifyEvidence(bad((x) => (x.held_mask = 0)), exp, e1.text)).toThrow(/held_mask/);
    // a HELD value that is not yesterday's value
    const lambdaIdx = 2;
    expect(o.clouds[lambdaIdx].carry).toBe("HELD");
    expect(() => verifyEvidence(bad((x) => (x.clouds[lambdaIdx].day_value_u += 10_000)), exp, e1.text)).toThrow(/lambda/);
    // not canonical, wrong day, wrong gpu, wrong method, wrong previous day
    expect(() => verifyEvidence(e2.text + " ", exp)).toThrow(/canonical/);
    expect(() => verifyEvidence(e2.text, { ...exp, day: "2026-12-08" })).toThrow(/expected/);
    expect(() => verifyEvidence(e2.text, { ...exp, gpu: "H200" })).toThrow(/expected/);
    expect(() => verifyEvidence(e2.text, { ...exp, methodHash: "00".repeat(32) })).toThrow(/method/);
    expect(() => verifyEvidence(e2.text, exp, e2.text)).toThrow(/day before/);
  });

  test("a CARRY day verifies as CARRY", () => {
    const { fixes: f } = computeDays(["2026-12-06"], SOURCE_PANELS.B200, {});
    const e = buildEvidence("B200", f[0]!);
    expect(verifyEvidence(e.text, { gpu: "B200", day: "2026-12-06" }).action).toBe("CARRY");
  });
});

// Real days: build evidence from the archived pages with @embr/sources (exactly what the reader
// publishes), then recompute each file with verify.ts, chained with its previous day's file.
const HAVE = archivesPresent().A || archivesPresent().C;
describe.skipIf(!HAVE)("recompute real archived evidence", () => {
  test(
    "Nov 8 to Nov 14, every GPU: verify(file, prev) reproduces the file exactly",
    () => {
      const days = dayRange("2026-11-01", "2026-11-14");
      const readings: Record<GpuId, Partial<Record<CloudId, HourReading[]>>> = { H100: {}, H200: {}, B200: {} };
      for (const p of listArchive({ from: days[0], to: days[days.length - 1] })) {
        const pg = loadPage(p);
        const r = safeParse(CLOUD_INFO[p.cloud].parser, pg.body, { at: p.fetched_at });
        for (const g of GPUS) (readings[g][p.cloud] ??= []).push(hourReading({ cloud: p.cloud, url: p.url, fetched_at: p.fetched_at, sha256: pg.sha256 }, r, g));
      }
      let checked = 0;
      for (const g of GPUS) {
        const { fixes } = computeDays(days, SOURCE_PANELS[g], readings[g]);
        const ev = fixes.map((f) => buildEvidence(g, f, { seeded: true }));
        for (let i = 7; i < ev.length; i++) {
          const v = verifyEvidence(ev[i]!.text, { gpu: g, day: fixes[i]!.day, methodHash: MH }, ev[i - 1]!.text);
          expect(v.values).toEqual(fixes[i]!.values);
          expect(v.held_mask).toBe(fixes[i]!.held_mask);
          expect(v.median_u).toBe(fixes[i]!.median_u);
          expect(v.status).toBe(fixes[i]!.status);
          expect(v.evidence_hash).toBe(ev[i]!.evidence_hash);
          expect(sha256Hex(new TextEncoder().encode(ev[i]!.text))).toBe(ev[i]!.evidence_hash);
          checked++;
        }
      }
      expect(checked).toBe(21);
    },
    120_000,
  );
});

describe("published seed evidence", () => {
  // the committed seed points carry the evidence hashes of the files on files.embr.s0nderlabs.com
  test("live file for 2026-11-19 H100 recomputes and matches the seed hash", async () => {
    if (process.env.EMBR_OFFLINE === "1") return;
    const seed = (await Bun.file(new URL("../../../packages/sources/seed/H100.json", import.meta.url)).json()) as { points: { day: string; evidence_hash: string; values: number[]; held_mask: number }[] };
    const pt = seed.points.find((p) => p.day === "2026-11-19")!;
    const [cur, prev] = await Promise.all(
      ["2026-11-19", "2026-11-18"].map((d) => fetch(`https://files.embr.s0nderlabs.com/evidence/${d}/H100.json`).then((r) => r.text())),
    );
    const v = verifyEvidence(cur!, { gpu: "H100", day: "2026-11-19", methodHash: MH }, prev);
    expect(v.evidence_hash).toBe(pt.evidence_hash);
    expect(v.values).toEqual(pt.values);
    expect(v.held_mask).toBe(pt.held_mask);
  });
});

describe("helpers", () => {
  test("gpuIdBytes pads to 8 and refuses long ids", () => {
    expect(gpuIdBytes("dH100")).toEqual([100, 72, 49, 48, 48, 0, 0, 0]);
    expect(() => gpuIdBytes("toolongid")).toThrow();
  });
  test("writeFailure", () => {
    expect(writeFailure({ txStatus: 2, receiverContractExecutionStatus: 0 })).toBeNull();
    expect(writeFailure({ txStatus: 0 })).toContain("FATAL");
    expect(writeFailure({ txStatus: 2, receiverContractExecutionStatus: 1 })).toContain("REVERTED");
  });
});
