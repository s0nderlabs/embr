// CoreWeave: public pricing page.
// URL: https://www.coreweave.com/pricing
//
// GPU instances are rows <div class="table-row-v2 ..."> holding
// <h3 class="table-model-name">NVIDIA HGX H100</h3>, the GPU count cell, and
// "On-Demand Price: <span class="item-value">$64.56</span> / Hour" for the whole 8-GPU instance.
// Rule: North America region (until late Nov 2026 the page had "REGION: NORTH AMERICA" and
// "REGION: EUROPE" tables; the Dec 2026 page has a single table and no region label, which is then
// read as is). Row named exactly "NVIDIA HGX <GPU>", on-demand instance price / GPU count,
// cent half up. Duplicate rows in scope must agree.

import { agree, all, fail, priceReading } from "../parse";
import { looksLikeHtml, textOf } from "../text";
import { GPUS, type CloudParser, type GpuReading, type ParseResult } from "../types";

interface Row {
  name: string;
  count: string;
  price: string | null;
}

function scopeOf(body: string): string | null {
  const markers = [...body.matchAll(/REGION:\s*([A-Za-z ]+?)\s*</gi)].map((m) => ({ at: m.index!, region: m[1]!.toUpperCase() }));
  if (markers.length === 0) return body;
  const na = markers.find((m) => m.region === "NORTH AMERICA");
  if (!na) return null;
  const next = markers.find((m) => m.at > na.at);
  return body.slice(na.at, next ? next.at : body.length);
}

function rowsOf(scope: string): Row[] {
  const starts = [...scope.matchAll(/<div\b[^>]*class="table-row-v2\b[^"]*"/g)].map((m) => m.index!);
  const rows: Row[] = [];
  for (let i = 0; i < starts.length; i++) {
    const seg = scope.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : scope.length);
    const name = /<h3\b[^>]*class="table-model-name"[^>]*>([\s\S]*?)<\/h3>/.exec(seg);
    if (!name) continue;
    const after = seg.slice(name.index! + name[0].length);
    const count = /<div class="table-v2-cell"><div>([\s\S]*?)<\/div><\/div>/.exec(after);
    const price = /On-Demand Price:\s*<span[^>]*>([\s\S]*?)<\/span>/.exec(seg);
    rows.push({ name: textOf(name[1]!), count: count ? textOf(count[1]!) : "", price: price ? textOf(price[1]!) : null });
  }
  return rows;
}

function parse(body: string): ParseResult {
  if (!looksLikeHtml(body, 50_000)) return all(fail("FETCH_FAILED", "not an html page of real size"));
  const scope = scopeOf(body);
  if (scope === null) return all(fail("LAYOUT_CHANGED", "region labels present but no NORTH AMERICA"));
  const rows = rowsOf(scope);
  if (rows.length === 0) return all(fail("LAYOUT_CHANGED", "no table-row-v2 rows with a model name"));
  const out = {} as ParseResult;
  for (const g of GPUS) {
    const mine = rows.filter((r) => r.name === `NVIDIA HGX ${g}`);
    if (mine.length === 0) {
      out[g] = fail("NO_ROW", `no NVIDIA HGX ${g} row`);
      continue;
    }
    const readings: GpuReading[] = mine.map((r) => {
      if (!/^\d+$/.test(r.count)) return fail("LAYOUT_CHANGED", `gpu count "${r.count.slice(0, 20)}"`);
      if (r.price === null) return fail("LAYOUT_CHANGED", "no On-Demand Price");
      if (/^(n\/a|-|)$/i.test(r.price)) return fail("NOT_RENTABLE", `price "${r.price}"`);
      return priceReading(r.price, Number(r.count));
    });
    const bad = readings.find((r) => r.state !== "OK");
    out[g] = bad ?? agree(readings, `${g} rows`);
  }
  return out;
}

export const coreweave: CloudParser = { cloud: "coreweave", version: "coreweave/1", parse };
