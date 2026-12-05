// Formula parity: the reader's stored-lines path gives exactly what @embr/sources computes
// directly, on synthetic days and on real archived days.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  archivesPresent,
  buildEvidence,
  CLOUD_INFO,
  computeDay,
  computeDays,
  dayIdOf,
  dayOfId,
  dayOfTs,
  GPUS,
  hourReading,
  listArchive,
  loadPage,
  PANELS,
  safeParse,
  verifyEvidence,
  type CloudId,
  type GpuId,
  type HourReading,
  type ParseResult,
} from "@embr/sources";
import { importArchive } from "../src/archive";
import { buildDay, carryAfterEvidence, carryInto, postableFromEvidence } from "../src/daily";
import { carryAfter as creCarryAfter, parseEvidence } from "../../cre/embr-fix/verify";
import { Store, toLine } from "../src/store";

const dirs: string[] = [];
const tmpStore = () => {
  const d = mkdtempSync(join(tmpdir(), "embr-reader-test-"));
  dirs.push(d);
  return new Store(d);
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const ok = (v: number) => ({ state: "OK" as const, value_u: v, reason: "" });
const miss = { state: "NO_ROW" as const, value_u: 0, reason: "no row" };
function res(h100: number | null, h200: number | null, b200: number | null): ParseResult {
  return { H100: h100 ? ok(h100) : miss, H200: h200 ? ok(h200) : miss, B200: b200 ? ok(b200) : miss };
}

/** synthetic day: cloud c reads `hours` hours with value base + c*10000 (+ jitter on odd hours) */
function fillDay(store: Store, day: string, plan: Partial<Record<CloudId, number>>) {
  const start = dayIdOf(day) * 86_400;
  Object.entries(plan).forEach(([c, hours], ci) => {
    for (let h = 0; h < (hours ?? 0); h++) {
      const v = 2_000_000 + ci * 10_000 + (h % 2) * 3_333;
      const at = start + h * 3600 + 120 + ci;
      store.append(
        toLine(
          { cloud: c as CloudId, url: CLOUD_INFO[c as CloudId].url, fetched_at: at, http_status: 200, bytes: 10, sha256: "ab".repeat(32), error: null },
          res(v, v + 1_000_000, c === "civo" ? null : v + 2_000_000),
        ),
      );
    }
  });
}

describe("daily from stored lines", () => {
  test("matches computeDay on the same readings, carry threads day to day", () => {
    const s = tmpStore();
    const all = { verda: 24, nebius: 24, lambda: 20, coreweave: 13, civo: 24, hyperstack: 24 };
    fillDay(s, "2026-12-06", all);
    fillDay(s, "2026-12-07", { ...all, coreweave: 5, lambda: 11 }); // two clouds go HELD
    const d6 = buildDay(s, "H100", "2026-12-06");
    const d7 = buildDay(s, "H100", "2026-12-07");
    // direct computation
    const r = (day: string) => s.readings(day).H100;
    const direct = computeDays(["2026-12-06", "2026-12-07"], PANELS.H100, { ...mergeReadings([r("2026-12-06"), r("2026-12-07")]) });
    expect(d6.fix).toEqual(direct.fixes[0]!);
    expect(d7.fix).toEqual(direct.fixes[1]!);
    expect(d7.fix.held).toBe(2);
    expect(d7.fix.held_mask).toBe(0b001100); // lambda (2) and coreweave (3) in panel order
    expect(d7.evidence.evidence_hash).toBe(buildEvidence("H100", direct.fixes[1]!).evidence_hash);
    expect(verifyEvidence(d7.evidence.text, d7.evidence.evidence_hash).ok).toBe(true);
    // stored carry is the carry after the day
    expect(s.carryAfter("H100", "2026-12-07")).toEqual(direct.carry);
  });

  test("carry rolls forward over days without a stored carry (no double counting, deterministic)", () => {
    const s = tmpStore();
    const all = { verda: 24, nebius: 24, lambda: 24, coreweave: 24, civo: 24, hyperstack: 24 };
    fillDay(s, "2026-12-01", all);
    fillDay(s, "2026-12-02", { verda: 24, nebius: 24, lambda: 24 });
    // nothing for 12-03, then compute 12-04 directly: roll must recompute 12-01..12-03
    fillDay(s, "2026-12-04", { verda: 24, nebius: 24, lambda: 24, civo: 24 });
    const b = buildDay(s, "H200", "2026-12-04");
    const rs = mergeReadings(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map((d) => s.readings(d).H200));
    const direct = computeDays(["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"], PANELS.H200, rs);
    expect(b.fix).toEqual(direct.fixes[7]!);
    // coreweave + hyperstack fresh on 12-01 only: HELD on 12-04 (miss 3)
    expect(b.fix.clouds.find((c) => c.cloud === "coreweave")).toMatchObject({ carry: "HELD", miss: 3 });
    // running it again gives the same bytes
    expect(buildDay(s, "H200", "2026-12-04").evidence.text).toBe(b.evidence.text);
  });

  test("an empty day carries (DEMO) and postable() reads values back from the file", () => {
    const s = tmpStore();
    const b = buildDay(s, "B200", "2026-12-06");
    expect(b.fix.action).toBe("CARRY");
    const p = postableFromEvidence(b.evidence.text);
    expect(p).toMatchObject({ day: "2026-12-06", gpu: "B200", values: [], held_mask: 0, action: "CARRY" });
    expect(p.evidence_hash).toBe(b.evidence.evidence_hash);
    expect(carryInto(s, "B200", "2026-12-07")).toEqual(b.carry);
  });
});

describe("carry from evidence", () => {
  test("carryAfterEvidence equals the CRE verifier's carryAfter", () => {
    const s = tmpStore();
    const all = { verda: 24, nebius: 24, lambda: 24, coreweave: 24, civo: 24, hyperstack: 24 };
    fillDay(s, "2026-12-01", all);
    fillDay(s, "2026-12-02", { verda: 24, nebius: 24, lambda: 24 });
    const b = buildDay(s, "H100", "2026-12-02");
    expect(carryAfterEvidence(b.evidence.text)).toEqual(creCarryAfter(parseEvidence(b.evidence.text)));
  });

  test("a cloud OUT for longer than the roll window keeps its miss count via the day-1 evidence", () => {
    const s = tmpStore();
    const all = { verda: 24, nebius: 24, lambda: 24, coreweave: 24, civo: 24, hyperstack: 24 };
    fillDay(s, "2026-11-20", all);
    const days: string[] = [];
    for (let d = dayIdOf("2026-11-21"); d <= dayIdOf("2026-12-05"); d++) {
      days.push(dayOfId(d));
      fillDay(s, dayOfId(d), { verda: 24, nebius: 24, lambda: 24, civo: 24 });
    }
    for (const d of days) buildDay(s, "H100", d);
    const truth = buildDay(s, "H100", "2026-12-06");
    expect(truth.fix.clouds.find((c) => c.cloud === "coreweave")).toMatchObject({ carry: "OUT", miss: 16 });
    // a host that lost its carry dir but has (or reads) the published day-1 file
    const fresh = tmpStore();
    for (const d of [...days, "2026-12-06"]) for (const l of s.lines(d)) fresh.append(l);
    const published = s.evidence("2026-12-05", "H100")!;
    const rebuilt = buildDay(fresh, "H100", "2026-12-06", { prevEvidence: published });
    expect(rebuilt.fix).toEqual(truth.fix);
    // without it the bounded roll restarts the miss count (values are still right)
    const bs = tmpStore();
    for (const d of [...days, "2026-12-06"]) for (const l of s.lines(d)) bs.append(l);
    const blind = buildDay(bs, "H100", "2026-12-06");
    expect(blind.fix.values).toEqual(truth.fix.values);
    expect(blind.fix.clouds.find((c) => c.cloud === "coreweave")).toMatchObject({ carry: "OUT", miss: 0 });
  });

  test("the published day-1 file wins over a divergent stored carry", () => {
    const s = tmpStore();
    fillDay(s, "2026-12-01", { verda: 24, nebius: 24, lambda: 24, coreweave: 24, civo: 24, hyperstack: 24 });
    const pub = buildDay(s, "H100", "2026-12-01").evidence.text;
    s.saveCarry("H100", "2026-12-01", {});
    expect(carryInto(s, "H100", "2026-12-02", pub)).toEqual(carryAfterEvidence(pub));
    expect(s.carryAfter("H100", "2026-12-01")).toEqual(carryAfterEvidence(pub));
  });
});

function mergeReadings(list: Partial<Record<CloudId, HourReading[]>>[]): Partial<Record<CloudId, HourReading[]>> {
  const out: Partial<Record<CloudId, HourReading[]>> = {};
  for (const r of list) for (const [c, xs] of Object.entries(r)) (out[c as CloudId] ??= []).push(...(xs ?? []));
  return out;
}

// Real archived days: import through the reader and compare with a direct parse of the same pages.
const HAVE = archivesPresent().A || archivesPresent().C;
describe.skipIf(!HAVE)("parity on archived days", () => {
  const days = ["2026-10-20", "2026-11-10", "2026-11-14"];
  test(
    "reader import + buildDay == direct parse + computeDays (values, mask, median, status, evidence)",
    () => {
      const s = tmpStore();
      for (const day of days) {
        const from = dayOfId(dayIdOf(day) - 8);
        importArchive(s, from, day);
        // direct: same pages, same formula, rolled from the same start
        const pages = listArchive({ from, to: day });
        const readings: Record<GpuId, Partial<Record<CloudId, HourReading[]>>> = { H100: {}, H200: {}, B200: {} };
        for (const p of pages) {
          const pg = loadPage(p);
          const r = safeParse(CLOUD_INFO[p.cloud].parser, pg.body, { at: p.fetched_at });
          for (const g of GPUS) (readings[g][p.cloud] ??= []).push(hourReading({ cloud: p.cloud, url: p.url, fetched_at: p.fetched_at, sha256: pg.sha256 }, r, g));
        }
        const span: string[] = [];
        for (let d = dayIdOf(day) - 7; d <= dayIdOf(day); d++) span.push(dayOfId(d));
        for (const g of GPUS) {
          const direct = computeDays(span, PANELS[g], readings[g]);
          const fresh = tmpStore(); // a store with no carry rolls from D-7, like `direct`
          importArchive(fresh, from, day);
          const b = buildDay(fresh, g, day);
          const want = direct.fixes[direct.fixes.length - 1]!;
          expect(b.fix).toEqual(want);
          expect(b.evidence.evidence_hash).toBe(buildEvidence(g, want).evidence_hash);
          expect(dayOfTs(want.day_id * 86_400)).toBe(day);
        }
      }
    },
    120_000,
  );
});
