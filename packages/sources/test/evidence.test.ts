import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonical } from "../src/canonical";
import { PANELS } from "../src/clouds";
import { buildEvidence, verifyEvidence } from "../src/evidence";
import { computeDay } from "../src/formula";
import { sha256Hex } from "../src/hash";
import { METHOD_ID, methodHash, methodObject } from "../src/method";
import type { CloudId, HourReading } from "../src/types";

// Pinned: a change here means the method changed. Bump METHOD_ID, update docs/METHOD.md and the
// on-chain method_hash of every index registered with the old one.
const PINNED_METHOD_HASH = "3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb";

const DAY = "2026-12-06";
const START = Date.parse(`${DAY}T00:00:00Z`) / 1000;
const PRICE: Record<CloudId, number> = { verda: 5_560_000, nebius: 4_500_000, lambda: 4_590_000, coreweave: 8_070_000, civo: 2_990_000, hyperstack: 3_840_000 };

function readings(): Partial<Record<CloudId, HourReading[]>> {
  const out: Partial<Record<CloudId, HourReading[]>> = {};
  for (const c of PANELS.H100) {
    out[c] = Array.from({ length: 24 }, (_, h) => ({
      fetched_at: START + h * 3600 + 120,
      url: `https://example.test/${c}`,
      sha256: sha256Hex(`${c}-${h}`),
      parser: `${c}/1`,
      state: c === "civo" && h < 3 ? ("FETCH_FAILED" as const) : ("OK" as const),
      value_u: c === "civo" && h < 3 ? 0 : PRICE[c],
    }));
  }
  return out;
}

describe("method", () => {
  test("hash is sha256 of the canonical method object and is pinned", () => {
    expect(methodHash()).toBe(sha256Hex(new TextEncoder().encode(canonical(methodObject()))));
    expect(methodHash()).toBe(PINNED_METHOD_HASH);
  });
  test("panels: the clouds per GPU", () => {
    const m = methodObject();
    expect(m.id).toBe(METHOD_ID);
    expect(m.gpus.H100).toEqual(["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"]);
    expect(m.gpus.H200).toEqual(["verda", "nebius", "coreweave", "civo", "hyperstack"]);
    expect(m.gpus.B200).toEqual(["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"]);
    expect(m.rules.min_reads).toBe(12);
    expect(m.rules.hold_days).toBe(5);
    for (const banned of ["runpod", "ccir", "crusoe", "ornn"]) expect(Object.keys(m.clouds)).not.toContain(banned);
  });
  test("docs/METHOD.md states the current method hash", () => {
    const md = readFileSync(join(import.meta.dir, "../../../docs/METHOD.md"), "utf8");
    expect(md).toContain(methodHash());
    expect(md).toContain(METHOD_ID);
  });
});

describe("evidence", () => {
  const { fix } = computeDay(DAY, PANELS.H100, readings());
  const ev = buildEvidence("H100", fix);

  test("content: per-hour readings, per-cloud day value, FRESH, values, median, status", () => {
    const o = ev.object;
    expect(o.gpu).toBe("H100");
    expect(o.day).toBe(DAY);
    expect(o.method_hash).toBe(methodHash());
    expect(o.clouds.length).toBe(6);
    expect(o.clouds[0]!.readings.length).toBe(24);
    const civo = o.clouds.find((c) => c.cloud === "civo")!;
    expect(civo.reads_ok).toBe(21);
    expect(civo.carry).toBe("FRESH");
    expect(o.values).toEqual([5_560_000, 4_500_000, 4_590_000, 8_070_000, 2_990_000, 3_840_000]);
    expect(o.median_u).toBe(4_550_000);
    expect(o.status).toBe("FULL");
    expect(o.n).toBe(6);
    expect(o.held_mask).toBe(0);
    expect(o.seeded).toBe(false);
  });

  test("evidence_hash = sha256 of the exact canonical bytes; text is ASCII without whitespace", () => {
    expect(ev.evidence_hash).toBe(sha256Hex(ev.bytes));
    expect(ev.text).toBe(canonical(JSON.parse(ev.text)));
    expect(/^[\x21-\x7e]*$/.test(ev.text.replace(/"[^"]*"/g, '""'))).toBe(true);
  });

  test("recompute check passes; any tampering fails", () => {
    expect(verifyEvidence(ev.text, ev.evidence_hash).ok).toBe(true);
    const tampered = ev.text.replace('"median_u":4550000', '"median_u":4560000');
    expect(tampered).not.toBe(ev.text);
    expect(verifyEvidence(tampered, ev.evidence_hash).ok).toBe(false);
    const pretty = JSON.stringify(JSON.parse(ev.text), null, 2);
    expect(verifyEvidence(pretty, ev.evidence_hash).ok).toBe(false);
    // not JSON, or a non-integer number: ok:false, never a throw
    expect(verifyEvidence(ev.text.slice(0, 40), ev.evidence_hash).ok).toBe(false);
    const fractional = ev.text.replace('"median_u":4550000', '"median_u":4.5');
    expect(fractional).not.toBe(ev.text);
    expect(verifyEvidence(fractional, ev.evidence_hash)).toMatchObject({ ok: false, canonical: false });
  });

  test("same input, same bytes (stability across builds)", () => {
    const again = buildEvidence("H100", computeDay(DAY, PANELS.H100, readings()).fix);
    expect(again.text).toBe(ev.text);
    expect(again.evidence_hash).toBe(ev.evidence_hash);
  });

  test("seeded flag changes the hash", () => {
    expect(buildEvidence("H100", fix, { seeded: true }).evidence_hash).not.toBe(ev.evidence_hash);
  });
});
