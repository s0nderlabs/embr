import { describe, expect, test } from "bun:test";
import { demoEvidenceUrl } from "../src/live/evidence";

const BASE = "https://files.embr.s0nderlabs.com/evidence";

describe("demo evidence links", () => {
  test("a demo fix that replays a seed day links to that real day's file", () => {
    expect(demoEvidenceUrl(BASE, "dH100", 20799, "03b42b379f34f9b5218c59719bd0caf043520f4c08eee768b44a4efea206dd28", "Series1")).toBe(`${BASE}/2026-11-19/H100.json`);
  });
  test("the hash lookup ignores case", () => {
    expect(demoEvidenceUrl(BASE, "dH100", 20799, "03b42b379f34f9b5218c59719bd0caf043520f4c08eee768b44a4efea206dd28".toUpperCase(), null)).toBe(`${BASE}/2026-11-19/H100.json`);
  });
  test("an unknown hash falls back to the demo path", () => {
    expect(demoEvidenceUrl(BASE, "dH100", 20799, "ab".repeat(32), "Series1")).toBe(`${BASE}/demo/Series1/20799.json`);
  });
});
