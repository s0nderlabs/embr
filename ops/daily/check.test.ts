import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonical } from "../../packages/sources/src/canonical";
import { buildEvidence } from "../../packages/sources/src/evidence";
import { sha256Hex } from "../../packages/sources/src/hash";
import { CLOUD_INFO, PANELS } from "../../packages/sources/src/clouds";
import { computeDays, dayIdOf } from "../../packages/sources/src/formula";
import { methodHash } from "../../packages/sources/src/method";
import type { CloudId, HourReading } from "../../packages/sources/src/types";
import {
  alertId,
  alertLines,
  DEFAULT_KEY,
  evalApiConfig,
  evalApiHealth,
  evalDemoFresh,
  evalDemoMonth,
  evalDemoRoll,
  evalFixStage,
  evalMcp,
  evalPostedFix,
  evalProgramHash,
  evalResolveDeployed,
  evalSol,
  fixStage,
  lastFails,
  MARKET_ACTIVE,
  MARKET_TOMBSTONED,
  newestVerifiedHash,
  record,
  summary,
  UPGRADEABLE_LOADER,
  type SeriesView,
  type SlotView,
} from "./logic";

const MH = methodHash();
const D1 = dayIdOf("2026-12-06");
const at = (day: number, h: number, m = 0) => day * 86_400 + h * 3600 + m * 60;

describe("fix stage (before the first post, not posted, posted)", () => {
  const idx = { firstDay: D1, nextDay: D1 };
  test("before the first real day: WAIT, not a crash or a FAIL", () => {
    const st = fixStage(at(D1, 1, 30), idx, 120, 60); // yesterday = Dec 5 < first day Dec 6
    expect(st).toEqual({ kind: "before-first", day: D1 - 1 });
    const r = evalFixStage("H100", st, D1)!;
    expect(r.status).toBe("WAIT");
    expect(r.text).toContain("not posted yet");
  });
  test("first day ended, CRE window: WAIT, then WARN after 01:00, then FAIL after 02:00", () => {
    expect(evalFixStage("H100", fixStage(at(D1 + 1, 0, 30), idx, 120, 60), D1)!.status).toBe("WAIT");
    expect(evalFixStage("H100", fixStage(at(D1 + 1, 1, 30), idx, 120, 60), D1)!.status).toBe("WARN");
    expect(evalFixStage("H100", fixStage(at(D1 + 1, 2, 0), idx, 120, 60), D1)!.status).toBe("FAIL");
  });
  test("an older missing day is late at any hour", () => {
    expect(evalFixStage("H100", fixStage(at(D1 + 2, 0, 10), idx, 120, 60), D1)!.status).toBe("FAIL");
  });
  test("posted: no stage verdict, evidence decides", () => {
    const st = fixStage(at(D1 + 1, 13, 30), { firstDay: D1, nextDay: D1 + 1 }, 120, 60);
    expect(st).toEqual({ kind: "posted", day: D1 });
    expect(evalFixStage("H100", st, D1)).toBeNull();
  });
});

// Two synthetic days (as in apps/cre/embr-fix/verify.test.ts): lambda goes HELD on day 2.
function synthetic(): Partial<Record<CloudId, HourReading[]>> {
  const out: Partial<Record<CloudId, HourReading[]>> = {};
  const plan: [CloudId, number, number][] = [
    ["verda", 24, 24],
    ["nebius", 24, 24],
    ["lambda", 24, 5],
    ["coreweave", 20, 20],
    ["civo", 0, 0],
    ["hyperstack", 24, 24],
  ];
  plan.forEach(([c, h1, h2], i) => {
    const rs: HourReading[] = [];
    for (const [start, hours] of [
      [D1 * 86_400, h1],
      [(D1 + 1) * 86_400, h2],
    ] as const)
      for (let h = 0; h < hours; h++)
        rs.push({ fetched_at: start + h * 3600 + 300 + i, url: CLOUD_INFO[c].url, sha256: "cd".repeat(32), parser: CLOUD_INFO[c].parser.version, state: "OK", value_u: 2_500_000 + i * 70_000 + (h % 3) * 1_111 });
    out[c] = rs;
  });
  return out;
}

describe("posted real fix: hash + RECOMPUTE MATCH", () => {
  const { fixes } = computeDays(["2026-12-06", "2026-12-07"], PANELS.H100, synthetic());
  const e1 = buildEvidence("H100", fixes[0]!);
  const e2 = buildEvidence("H100", fixes[1]!);
  const slot = (o: Partial<SlotView> = {}): SlotView => ({
    day: D1 + 1,
    value: fixes[1]!.median_u!,
    status: ["FULL", "DEGRADED", "DEMO", "CARRIED"].indexOf(fixes[1]!.status),
    flags: 2,
    n: fixes[1]!.values.length,
    fresh: fixes[1]!.fresh,
    postedTs: at(D1 + 2, 0, 46),
    evidenceHash: e2.evidence_hash,
    ...o,
  });
  const ev = { status: 200, text: e2.text, header: e2.evidence_hash };
  const prev = { status: 200, text: e1.text };

  test("matching file and value: PASS, HELD proven by the previous file", () => {
    expect(fixes[1]!.held_mask).not.toBe(0);
    const r = evalPostedFix({ gpu: "H100", slot: slot(), methodHash: MH, ev, prev });
    expect(r.status).toBe("PASS");
    expect(r.text).toContain("RECOMPUTE MATCH");
    expect(r.text).toContain("by CRE");
    expect(r.text).toContain("holds prev");
  });
  test("standby writer and a 404 previous file still pass", () => {
    const r = evalPostedFix({ gpu: "H100", slot: slot({ flags: 0 }), methodHash: MH, ev, prev: { status: 404 } });
    expect(r.status).toBe("PASS");
    expect(r.text).toContain("by standby");
  });
  test("on-chain value differs from the recompute: FAIL", () => {
    const r = evalPostedFix({ gpu: "H100", slot: slot({ value: fixes[1]!.median_u! + 10_000 }), methodHash: MH, ev, prev });
    expect(r.status).toBe("FAIL");
    expect(r.text).toContain("RECOMPUTE MISMATCH");
  });
  test("on-chain hash differs from the file: FAIL", () => {
    expect(evalPostedFix({ gpu: "H100", slot: slot({ evidenceHash: "00".repeat(32) }), methodHash: MH, ev, prev }).status).toBe("FAIL");
  });
  test("a file whose own conclusions were edited (hash re-posted to match) is refused by the recompute", () => {
    const o = JSON.parse(e2.text);
    o.median_u += 10_000;
    const text = canonical(o);
    const h = sha256Hex(text);
    const r = evalPostedFix({ gpu: "H100", slot: slot({ evidenceHash: h, value: o.median_u }), methodHash: MH, ev: { status: 200, text, header: h }, prev });
    expect(r.status).toBe("FAIL");
    expect(r.text).toContain("RECOMPUTE MISMATCH");
  });
  test("file missing, header mismatch, wrong method, unreadable previous file: FAIL", () => {
    expect(evalPostedFix({ gpu: "H100", slot: slot(), methodHash: MH, ev: { status: 404, text: "nope" }, prev }).status).toBe("FAIL");
    expect(evalPostedFix({ gpu: "H100", slot: slot(), methodHash: MH, ev: { ...ev, header: "ab".repeat(32) }, prev }).status).toBe("FAIL");
    expect(evalPostedFix({ gpu: "H100", slot: slot(), methodHash: "11".repeat(32), ev, prev }).status).toBe("FAIL");
    expect(evalPostedFix({ gpu: "H100", slot: slot(), methodHash: MH, ev, prev: { status: 500 } }).status).toBe("FAIL");
  });
  test("a CARRIED day is a WARN (nothing to recompute); a LATE post is a WARN", () => {
    expect(evalPostedFix({ gpu: "H100", slot: slot({ status: 3, n: 0, fresh: 0 }), methodHash: MH, ev: { status: 404 }, prev: null }).status).toBe("WARN");
    expect(evalPostedFix({ gpu: "H100", slot: slot({ flags: 3 }), methodHash: MH, ev, prev }).status).toBe("WARN");
  });
});

describe("demo index", () => {
  const base: SeriesView = {
    address: "S1",
    month: 24_321,
    label: "2026-10",
    longMarket: "L1",
    shortMarket: "M1",
    k: 31,
    syncedK: 31,
    n: 31,
    longStatus: MARKET_TOMBSTONED,
    shortStatus: null,
    keeperLong: 0n,
    keeperShort: 0n,
    endTs: 10_000,
  };
  const live: SeriesView = { ...base, address: "S2", month: 24_322, label: "2026-11", k: 8, syncedK: 9, n: 30, longStatus: MARKET_ACTIVE, shortStatus: MARKET_ACTIVE, endTs: 50_000 };

  test("fresh: last post age against the limit", () => {
    expect(evalDemoFresh("dH100", [0, 1000, 1500], 2000, 1800).status).toBe("PASS");
    expect(evalDemoFresh("dH100", [0, 100], 2000, 1800).status).toBe("FAIL");
    expect(evalDemoFresh("dH100", [0, 0], 2000, 1800).status).toBe("FAIL");
  });
  test("live month needs a series with both markets set and active", () => {
    expect(evalDemoMonth("dH100", 24_322, "2026-11", [base, live]).status).toBe("PASS");
    expect(evalDemoMonth("dH100", 24_323, "2026-12", [base, live]).status).toBe("FAIL");
    expect(evalDemoMonth("dH100", 24_322, "2026-11", [{ ...live, shortMarket: DEFAULT_KEY }]).status).toBe("FAIL");
    expect(evalDemoMonth("dH100", 24_322, "2026-11", [{ ...live, longStatus: 3 }]).status).toBe("FAIL");
  });
  test("roll: past months final + tombstoned + settled; not due yet is not a FAIL", () => {
    expect(evalDemoRoll("dH100", 24_322, [base, live], 20_000, 5400).status).toBe("PASS");
    const open = { ...base, longStatus: MARKET_ACTIVE };
    expect(evalDemoRoll("dH100", 24_322, [open, live], 12_000, 5400).status).toBe("PASS"); // rolling, due at 15_400
    const r = evalDemoRoll("dH100", 24_322, [open, live], 16_000, 5400);
    expect(r.status).toBe("FAIL");
    expect(r.text).toContain("market not tombstoned");
    expect(evalDemoRoll("dH100", 24_322, [{ ...base, syncedK: 30 }, live], 16_000, 5400).text).toContain("not final");
    expect(evalDemoRoll("dH100", 24_322, [{ ...base, keeperShort: 500n }, live], 16_000, 5400).text).toContain("not settled");
    expect(evalDemoRoll("dH100", 24_322, [live], 16_000, 5400).status).toBe("WAIT");
  });
});

describe("program and resolver", () => {
  test("newest verified build hash by mtime", () => {
    const dir = mkdtempSync(join(tmpdir(), "embr-verify-"));
    for (const [c, h, t] of [
      ["aaaa", "a".repeat(64), 1_000],
      ["bbbb", "b".repeat(64), 2_000],
    ] as const) {
      mkdirSync(join(dir, c));
      writeFileSync(join(dir, c, "executable-hash.txt"), `${h}\n`);
      utimesSync(join(dir, c, "executable-hash.txt"), t, t);
    }
    expect(newestVerifiedHash(dir)).toEqual({ commit: "bbbb", hash: "b".repeat(64) });
    expect(newestVerifiedHash(join(dir, "missing"))).toBeNull();
  });
  test("deployed hash must equal the verified build", () => {
    const want = { commit: "2f53fcd", hash: "d".repeat(64) };
    expect(evalProgramHash(want, { code: 0, out: `deployed program hash ${"d".repeat(64)}\nMATCH` }).status).toBe("PASS");
    expect(evalProgramHash(want, { code: 1, out: `deployed program hash ${"e".repeat(64)}\nDIFFERS` }).status).toBe("FAIL");
    expect(evalProgramHash(want, { code: 1, out: "solana: command not found" }).status).toBe("FAIL");
    expect(evalProgramHash(null, { code: 1, out: "" }).status).toBe("FAIL");
  });
  test("embr-resolve deployed", () => {
    expect(evalResolveDeployed("res6", { owner: UPGRADEABLE_LOADER, programData: "PD" }, { bytes: 200_000 }).status).toBe("PASS");
    expect(evalResolveDeployed("res6", null, null).status).toBe("FAIL");
    expect(evalResolveDeployed("res6", { owner: UPGRADEABLE_LOADER, programData: "PD" }, null).status).toBe("FAIL");
  });
});

describe("balances and endpoints", () => {
  test("SOL thresholds: FAIL below, WARN under 2x", () => {
    expect(evalSol("keeper", "K", 0.4, 0.15).status).toBe("PASS");
    expect(evalSol("faucet-op", "F", 0.15, 0.1).status).toBe("WARN");
    expect(evalSol("agent-gas", "A", 0.019, 0.05).status).toBe("FAIL");
  });
  test("api health, config, mcp", () => {
    expect(evalApiHealth({ status: 200, json: { ok: true, mock: false, chain: { initialized: true } } }).status).toBe("PASS");
    expect(evalApiHealth({ status: 200, json: { ok: true, mock: true } }).status).toBe("FAIL");
    expect(evalApiHealth({ status: 0, json: undefined, error: "timeout" }).status).toBe("FAIL");
    const want = { programId: "P", usdMint: "U" };
    expect(evalApiConfig({ status: 200, json: { programId: "P", usdMint: "U", cluster: "devnet" } }, want).status).toBe("PASS");
    expect(evalApiConfig({ status: 200, json: { programId: "X", usdMint: "U", cluster: "devnet" } }, want).status).toBe("FAIL");
    expect(evalMcp("u", { status: 401 }).status).toBe("PASS");
    expect(evalMcp("u", { status: 200 }).status).toBe("FAIL");
  });
});

describe("report and alerts", () => {
  test("ids, record, summary, open + resolve lines", () => {
    expect(alertId("sol:agent-gas")).toBe("DAILY_SOL_AGENT_GAS");
    expect(alertId("fix:H100")).toBe("DAILY_FIX_H100");
    const rec = record(
      [
        { id: "fix:H100", status: "WAIT", text: "not posted yet" },
        { id: "sol:agent-gas", status: "FAIL", text: "low" },
        { id: "api:health", status: "PASS", text: "ok" },
      ],
      1_796_600_000,
      "mac",
    );
    expect(rec.ok).toBe(false);
    expect(rec.fails).toEqual(["sol:agent-gas"]);
    expect(summary(rec)).toContain("1 FAIL");
    const lines = alertLines(rec, ["api:health", "gone:check"]);
    expect(lines).toEqual([
      { kind: "open", id: "DAILY_SOL_AGENT_GAS", text: "DAILY sol:agent-gas: low" },
      { kind: "resolve", id: "DAILY_API_HEALTH", text: "DAILY api:health: resolved" },
    ]);
    expect(lastFails(`${JSON.stringify(rec)}\n{torn`)).toEqual(["sol:agent-gas"]);
    expect(lastFails("")).toEqual([]);
  });
});
