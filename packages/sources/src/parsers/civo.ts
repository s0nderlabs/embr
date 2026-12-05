// Civo: public pricing page.
// URL: https://www.civo.com/pricing
//
// Each GPU has its own <table> found by its <caption> ("NVIDIA H100 SXM GPU pricing",
// "NVIDIA H200 SXM GPU pricing", "NVIDIA B200 GPU pricing"). Rows carry a product detail
// "8 x NVIDIA H100 - 80GB" and an on-demand cell whose hourly line is the instance price.
// Rule: the 8x row, else the 1x row; instance price / GPU count, cent half up.
// "N/A" means the GPU cannot be rented on demand (B200 since Oct 2026): NOT_RENTABLE.

import { all, fail, priceReading } from "../parse";
import { looksLikeHtml, textOf } from "../text";
import { GPUS, type CloudParser, type GpuId, type GpuReading, type ParseResult } from "../types";

interface Row {
  count: number;
  detail: string;
  price: string | null;
}

function tableFor(body: string, g: GpuId): { html: string } | "none" | "many" {
  const re = /<caption[^>]*>([\s\S]*?)<\/caption>/g;
  const hits: number[] = [];
  const want = new RegExp(`^NVIDIA ${g}\\b.*\\bGPU pricing$`, "i");
  for (let m; (m = re.exec(body)); ) if (want.test(textOf(m[1]!))) hits.push(m.index);
  if (hits.length === 0) return "none";
  if (hits.length > 1) return "many";
  const end = body.indexOf("</table>", hits[0]!);
  return { html: body.slice(hits[0]!, end < 0 ? body.length : end) };
}

function rowsOf(table: string): Row[] {
  const rows: Row[] = [];
  const re = /<tr\b[^>]*>([\s\S]*?)<\/tr>/g;
  for (let m; (m = re.exec(table)); ) {
    const det = /class="product-detail"[^>]*>([\s\S]*?)<\/div>/.exec(m[1]!);
    if (!det) continue;
    const detail = textOf(det[1]!);
    const cm = /^(\d+)\s*x\s/i.exec(detail);
    const od = /class="[^"]*\bon-demand-pricing\b[^"]*"[^>]*>([\s\S]*?)<\/td>/.exec(m[1]!);
    let price: string | null = null;
    if (od) {
      const hourly = /<div\b[^>]*data-option="hourly"[^>]*>([\s\S]*?)<span/.exec(od[1]!);
      price = hourly ? textOf(hourly[1]!) : null;
    }
    rows.push({ count: cm ? Number(cm[1]) : 0, detail, price });
  }
  return rows;
}

function read(row: Row, g: GpuId): GpuReading {
  if (!new RegExp(`\\b${g}\\b`).test(row.detail)) return fail("LAYOUT_CHANGED", `row "${row.detail.slice(0, 40)}" does not name ${g}`);
  if (row.price === null) return fail("LAYOUT_CHANGED", "no hourly on-demand price");
  if (/^n\/a$/i.test(row.price)) return fail("NOT_RENTABLE", "on-demand price N/A");
  return priceReading(row.price, row.count);
}

function parse(body: string): ParseResult {
  if (!looksLikeHtml(body, 50_000)) return all(fail("FETCH_FAILED", "not an html page of real size"));
  if (!/<caption/i.test(body)) return all(fail("LAYOUT_CHANGED", "no table captions"));
  const out = {} as ParseResult;
  for (const g of GPUS) {
    const t = tableFor(body, g);
    if (t === "none") {
      out[g] = fail("NO_ROW", `no ${g} table`);
      continue;
    }
    if (t === "many") {
      out[g] = fail("LAYOUT_CHANGED", `more than one ${g} table`);
      continue;
    }
    const rows = rowsOf(t.html);
    if (rows.length === 0) {
      out[g] = fail("LAYOUT_CHANGED", `${g} table has no rows`);
      continue;
    }
    const eight = rows.filter((r) => r.count === 8);
    const one = rows.filter((r) => r.count === 1);
    const use = eight.length ? eight : one;
    if (use.length === 0) {
      out[g] = fail("NO_ROW", `no 8x or 1x ${g} row`);
      continue;
    }
    if (use.length > 1) {
      out[g] = fail("LAYOUT_CHANGED", `more than one ${eight.length ? 8 : 1}x ${g} row`);
      continue;
    }
    out[g] = read(use[0]!, g);
  }
  return out;
}

export const civo: CloudParser = { cloud: "civo", version: "civo/1", parse };
