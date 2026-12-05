// Seed builder: re-parse every archived raw page with embr's parsers, run embr's daily formula,
// and write per-GPU history JSON for the chart. Every point is flagged seeded: true. Seeded days
// are history for display only: they are never posted on-chain as fixes.
//
//   bun run scripts/seed.ts [--out DIR] [--evidence DIR] [--until YYYY-MM-DD]
//
// --out       where H100.json / H200.json / B200.json go (default: packages/sources/seed)
// --evidence  also write each day's canonical evidence file (<DIR>/<day>/<GPU>.json)
// --until     last day to include (default: the last fully finished UTC day)
// Days with no archived page at all split the history into segments; the HELD carry restarts after
// a gap (a price is never held across days we did not read). Days that end DEMO are skipped.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listArchive, loadPage } from "../src/archive";
import { CLOUD_INFO, PANELS } from "../src/clouds";
import { buildEvidence } from "../src/evidence";
import { hourReading } from "../src/fetch";
import { computeDays, dayIdOf, dayOfId, dayOfTs, DAY_SECS } from "../src/formula";
import { METHOD_ID, methodHash } from "../src/method";
import { usd } from "../src/money";
import { safeParse } from "../src/parse";
import { GPUS, type CloudId, type GpuId, type HourReading } from "../src/types";

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i > 0 ? (process.argv[i + 1] ?? null) : null;
}

const outDir = arg("--out") ?? join(import.meta.dir, "..", "seed");
const evDir = arg("--evidence");
const lastFull = dayOfTs(Math.floor(Date.now() / 1000) - DAY_SECS);
const until = arg("--until") ?? lastFull;

const pages = listArchive({ to: until });
if (pages.length === 0) {
  console.error("no archived pages found (set EMBR_ARCHIVE_A / EMBR_ARCHIVE_C)");
  process.exit(1);
}

// readings[gpu][cloud] = hourly readings
const readings: Record<GpuId, Partial<Record<CloudId, HourReading[]>>> = { H100: {}, H200: {}, B200: {} };
const daysWithPages = new Set<string>();
for (const p of pages) {
  const page = loadPage(p);
  const r = safeParse(CLOUD_INFO[p.cloud].parser, page.body, { at: p.fetched_at });
  const fetch = { cloud: p.cloud, url: p.url, fetched_at: p.fetched_at, sha256: page.sha256 };
  daysWithPages.add(dayOfTs(p.fetched_at));
  for (const g of GPUS) (readings[g][p.cloud] ??= []).push(hourReading(fetch, r, g));
}

// contiguous segments of days that have at least one archived page
const allDays = [...daysWithPages].filter((d) => d <= until).sort();
const segments: string[][] = [];
for (const d of allDays) {
  const seg = segments[segments.length - 1];
  if (seg && dayIdOf(d) === dayIdOf(seg[seg.length - 1]!) + 1) seg.push(d);
  else segments.push([d]);
}
const gaps: { from: string; to: string }[] = [];
for (let i = 1; i < segments.length; i++) {
  const prevEnd = dayIdOf(segments[i - 1]![segments[i - 1]!.length - 1]!);
  const nextStart = dayIdOf(segments[i]![0]!);
  gaps.push({ from: dayOfId(prevEnd + 1), to: dayOfId(nextStart - 1) });
}
const lastSeg = segments[segments.length - 1];
if (lastSeg) {
  const end = dayIdOf(lastSeg[lastSeg.length - 1]!);
  if (end < dayIdOf(until)) gaps.push({ from: dayOfId(end + 1), to: until });
}

/** human note derived from the points actually written, so it cannot drift from them */
function seedNote(pts: { day: string }[]): string {
  if (pts.length === 0) return "No seeded days. Display history only, never posted on-chain.";
  const span = pts[0]!.day === pts[pts.length - 1]!.day ? pts[0]!.day : `${pts[0]!.day} to ${pts[pts.length - 1]!.day}`;
  return `Seeded from archived hourly page reads, re-parsed and recomputed with embr's method: ${pts.length} days, ${span} (UTC). Days with no archived page are listed in gaps, days left unpriced (DEMO) in skipped. Display history only, never posted on-chain.`;
}

const mh = methodHash();
mkdirSync(outDir, { recursive: true });
for (const g of GPUS) {
  const panel = PANELS[g];
  const points: unknown[] = [];
  const skipped: { day: string; reason: string }[] = [];
  for (const seg of segments) {
    const { fixes } = computeDays(seg, panel, readings[g]);
    for (const f of fixes) {
      if (f.action !== "POST" || f.median_u === null) {
        skipped.push({ day: f.day, reason: `${f.status}: ${f.fresh} fresh cloud(s)` });
        continue;
      }
      const ev = buildEvidence(g, f, { seeded: true, method_hash: mh });
      if (evDir) {
        mkdirSync(join(evDir, f.day), { recursive: true });
        writeFileSync(join(evDir, f.day, `${g}.json`), ev.text);
      }
      const clouds: Record<string, number | null> = {};
      const carry: Record<string, string> = {};
      for (const c of f.clouds) {
        clouds[c.cloud] = c.value_u;
        carry[c.cloud] = c.carry;
      }
      points.push({
        day: f.day,
        day_id: f.day_id,
        value_u: f.median_u,
        status: f.status,
        fresh: f.fresh,
        held: f.held,
        n: f.values.length,
        values: f.values,
        held_mask: f.held_mask,
        clouds,
        carry,
        evidence_hash: ev.evidence_hash,
        seeded: true,
      });
    }
  }
  const doc = {
    gpu: g,
    seeded: true,
    note: seedNote(points as { day: string }[]),
    method_id: METHOD_ID,
    method_hash: mh,
    panel,
    generated_at: new Date().toISOString(),
    until,
    gaps,
    skipped,
    points,
  };
  writeFileSync(join(outDir, `${g}.json`), JSON.stringify(doc, null, 1) + "\n");
  const pts = points as { day: string; value_u: number; status: string }[];
  console.log(
    `${g}: ${pts.length} days (${pts[0]?.day} .. ${pts[pts.length - 1]?.day}), skipped ${skipped.length}, ` +
      `first $${pts[0] ? usd(pts[0].value_u) : "-"}, last $${pts.length ? usd(pts[pts.length - 1]!.value_u) : "-"}, ` +
      `FULL ${pts.filter((p) => p.status === "FULL").length}, DEGRADED ${pts.filter((p) => p.status === "DEGRADED").length}`,
  );
}
console.log(`gaps: ${gaps.map((x) => `${x.from}..${x.to}`).join(", ") || "none"}`);
console.log(`pages read: ${pages.length}; written to ${outDir}${evDir ? `, evidence to ${evDir}` : ""}`);
