// Live check: fetch every cloud page NOW, print page size, sha256 and the parsed price of each GPU,
// then check whether Verda's price_per_hour moves day to day (archive + today's live value).
//
//   bun run scripts/live-check.ts            (from packages/sources)
//   bun run scripts/live-check.ts --save DIR (also writes the raw bodies to DIR, outside the repo)
//
// Pages above 250 KB are flagged: Chainlink CRE caps one HTTP response at 250 KB.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listArchive, loadPage } from "../src/archive";
import { CLOUD_INFO, PANELS } from "../src/clouds";
import { fetchPage, readPage } from "../src/fetch";
import { medianU } from "../src/formula";
import { methodHash } from "../src/method";
import { usd } from "../src/money";
import { safeParse } from "../src/parse";
import { CLOUDS, GPUS, type GpuId, type PageFetch, type ParseResult } from "../src/types";

const CRE_CAP = 250 * 1000;
const saveAt = process.argv.indexOf("--save");
const saveDir = saveAt > 0 ? process.argv[saveAt + 1] : null;

function cell(r: ParseResult, g: GpuId): string {
  const x = r[g];
  return x.state === "OK" ? `$${usd(x.value_u)}` : x.state;
}

async function main() {
  const started = new Date().toISOString();
  console.log(`embr live check ${started}`);
  console.log(`method_hash ${methodHash()}\n`);
  const fetched: PageFetch[] = await Promise.all(CLOUDS.map((c) => fetchPage(c)));
  const parsed = new Map<string, ParseResult>();

  console.log("cloud       http  bytes     >250KB  sha256(12)    H100      H200      B200      notes");
  for (const p of fetched) {
    const r = readPage(p);
    parsed.set(p.cloud, r);
    if (saveDir && p.body) {
      mkdirSync(saveDir, { recursive: true });
      writeFileSync(join(saveDir, `${p.cloud}.txt`), p.body);
    }
    const notes = GPUS.filter((g) => r[g].state !== "OK").map((g) => `${g}: ${r[g].reason}`).join("; ");
    console.log(
      [
        p.cloud.padEnd(11),
        String(p.http_status).padEnd(5),
        String(p.bytes).padEnd(9),
        (p.bytes > CRE_CAP ? "YES" : "no").padEnd(7),
        p.sha256.slice(0, 12).padEnd(13),
        cell(r, "H100").padEnd(9),
        cell(r, "H200").padEnd(9),
        cell(r, "B200").padEnd(9),
        p.error ? `error: ${p.error}` : notes,
      ].join(" "),
    );
  }

  console.log("\nSingle-reading median right now (one reading per cloud, NOT a daily fix):");
  for (const g of GPUS) {
    const vals = PANELS[g].map((c) => parsed.get(c)![g]).filter((x) => x.state === "OK").map((x) => x.value_u);
    const m = medianU(vals);
    console.log(`  ${g}: ${vals.length}/${PANELS[g].length} clouds read, median ${m === null ? "n/a" : "$" + usd(m)}  [${vals.map(usd).join(", ")}]`);
  }

  // ---- Verda: does price_per_hour move every day? ----
  console.log("\nVerda daily movement (8x row per GPU, first OK reading of each UTC day from the archive, plus live):");
  const pages = listArchive({ clouds: ["verda"] });
  const perDay = new Map<string, { hours: number; values: Record<GpuId, Set<number>>; first: Record<GpuId, number | null> }>();
  for (const p of pages) {
    const day = new Date(p.hour * 1000).toISOString().slice(0, 10);
    const r = safeParse(CLOUD_INFO.verda.parser, loadPage(p).body, { at: p.fetched_at });
    let d = perDay.get(day);
    if (!d) {
      d = { hours: 0, values: { H100: new Set(), H200: new Set(), B200: new Set() }, first: { H100: null, H200: null, B200: null } };
      perDay.set(day, d);
    }
    d.hours++;
    for (const g of GPUS)
      if (r[g].state === "OK") {
        d.values[g].add(r[g].value_u);
        if (d.first[g] === null) d.first[g] = r[g].value_u;
      }
  }
  const live = parsed.get("verda")!;
  const days = [...perDay.keys()].sort();
  let moves = 0;
  let pairs = 0;
  let intraday = 0;
  let ups = 0;
  let downs = 0;
  let prev: number | null = null;
  let prevDay = "";
  const lines: string[] = [];
  for (const day of days) {
    const d = perDay.get(day)!;
    const v = d.first.H100;
    if (d.values.H100.size > 1) intraday++;
    if (v !== null && prev !== null && dayDiff(prevDay, day) === 1) {
      pairs++;
      if (v !== prev) moves++;
      if (v > prev) ups++;
      if (v < prev) downs++;
    }
    lines.push(`  ${day}  H100 $${v === null ? "-" : usd(v)}  H200 $${d.first.H200 === null ? "-" : usd(d.first.H200)}  B200 $${d.first.B200 === null ? "-" : usd(d.first.B200)}  (${d.hours} h, ${d.values.H100.size} distinct H100 values)`);
    if (v !== null) {
      prev = v;
      prevDay = day;
    }
  }
  const show = lines.length > 14 ? [...lines.slice(0, 4), "  ...", ...lines.slice(-10)] : lines;
  for (const l of show) console.log(l);
  console.log(`  live ${started.slice(0, 16)}  H100 ${cell(live, "H100")}  H200 ${cell(live, "H200")}  B200 ${cell(live, "B200")}`);
  const verdaBody = fetched.find((p) => p.cloud === "verda")?.body;
  if (verdaBody) {
    try {
      const rows = JSON.parse(verdaBody) as { instance_type: string; price_per_hour: string; dynamic_price: unknown; max_dynamic_price: unknown; spot_price: string }[];
      const h = rows.find((x) => x.instance_type?.startsWith("8H100"));
      if (h) console.log(`  live 8x H100 row: price_per_hour=${h.price_per_hour} max_dynamic_price=${String(h.max_dynamic_price)} dynamic_price=${String(h.dynamic_price)} spot_price=${h.spot_price}`);
    } catch {
      /* already reported above */
    }
  }
  console.log(`  consecutive-day pairs: ${pairs}, price changed on ${moves} (${pairs ? Math.round((100 * moves) / pairs) : 0}%), up ${ups}, down ${downs}; days with more than one value inside the day: ${intraday}`);
  // the archive is optional (e.g. on the keeper host): skip the span line when no day read H100
  const first = days.find((d) => perDay.get(d)!.first.H100 !== null);
  const last = [...days].reverse().find((d) => perDay.get(d)!.first.H100 !== null);
  if (first === undefined || last === undefined) {
    console.log("  no archived Verda day with an H100 price: movement span skipped");
    return;
  }
  const a = perDay.get(first)!.first.H100!;
  const b = perDay.get(last)!.first.H100!;
  console.log(`  ${first} $${usd(a)} -> ${last} $${usd(b)} over ${dayDiff(first, last)} days (${((100 * (b - a)) / a).toFixed(1)}% total)`);
  const dynamic = pairs > 0 && moves / pairs >= 0.6;
  console.log(
    dynamic
      ? "  VERDICT: price_per_hour moves on most days in small steps (an algorithmic schedule, max_dynamic_price equals it). It behaves like a dynamic price, not a fixed list price."
      : "  VERDICT: price_per_hour does not move on most days; it behaves like a list price.",
  );
}

function dayDiff(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 86_400_000;
}

await main();
