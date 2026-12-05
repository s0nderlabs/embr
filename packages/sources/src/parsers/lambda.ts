// Lambda: public pricing page (lambda.ai/pricing, served from lambda.com).
// URL: https://lambda.ai/pricing
//
// The "Instances pricing" block has tabs 8x / 4x / 2x / 1x, each a table of rows
// <tr data-plan="NVIDIA HGX H100"> ... <td data-label="PRICE/GPU/HR*">$4.59</td>. Prices are
// already per GPU-hour. Rule: the 8x tab row, else the 1x tab row.
// Since Nov 2 2026 the 8x rows are named "NVIDIA HGX <GPU>" (before: "NVIDIA <GPU> SXM[6]").
// A row in the tab that names one of our GPUs under any other name is refused (LAYOUT_CHANGED)
// rather than silently falling back to another tab. PCIe rows are a different product and ignored.

import { agree, all, fail, priceReading } from "../parse";
import { looksLikeHtml, textOf } from "../text";
import { GPUS, type CloudParser, type GpuId, type GpuReading, type ParseResult } from "../types";

const KNOWN: Record<GpuId, string[]> = {
  H100: ["NVIDIA HGX H100", "NVIDIA H100 SXM"],
  H200: ["NVIDIA HGX H200", "NVIDIA H200 SXM"],
  B200: ["NVIDIA HGX B200", "NVIDIA B200 SXM6", "NVIDIA B200 SXM"],
};

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? m[1]! : null;
}

/** map tab label -> panel html, for buttons with role="tab" */
function tabPanels(body: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
  for (let m; (m = re.exec(body)); ) {
    const tag = m[1]!;
    if (attr(" " + tag, "role") !== "tab") continue;
    const label = textOf(m[2]!);
    const id = attr(" " + tag, "aria-controls");
    if (!id) continue;
    const at = body.indexOf(`id="${id}"`);
    if (at < 0) continue;
    const end = body.indexOf("</table>", at);
    if (end < 0) continue;
    const list = out.get(label) ?? [];
    list.push(body.slice(at, end));
    out.set(label, list);
  }
  return out;
}

interface Row {
  plan: string;
  price: string;
}

function rowsOf(panel: string): Row[] {
  const rows: Row[] = [];
  const re = /<tr\b[^>]*\bdata-plan="([^"]*)"[^>]*>([\s\S]*?)<\/tr>/g;
  for (let m; (m = re.exec(panel)); ) {
    const cell = /data-label="PRICE\/GPU\/HR\*?"[^>]*>([\s\S]*?)<\/td>/.exec(m[2]!);
    rows.push({ plan: textOf(m[1]!), price: cell ? textOf(cell[1]!) : "" });
  }
  return rows;
}

function readTab(rows: Row[], g: GpuId): GpuReading | null {
  const tok = new RegExp(`\\b${g}\\b`);
  const mine = rows.filter((r) => tok.test(r.plan) && !/pcie/i.test(r.plan));
  if (mine.length === 0) return null;
  const readings = mine.map((r) => {
    if (!KNOWN[g].includes(r.plan)) return fail("LAYOUT_CHANGED", `unknown row name "${r.plan.slice(0, 40)}"`);
    if (/^(n\/a|-|\u2013|\u2014|)$/i.test(r.price)) return fail("NOT_RENTABLE", `price "${r.price}"`);
    return priceReading(r.price, 1);
  });
  const bad = readings.find((r) => r.state !== "OK");
  return bad ?? agree(readings, `${g} rows`);
}

function parse(body: string): ParseResult {
  if (!looksLikeHtml(body, 20_000)) return all(fail("FETCH_FAILED", "not an html page of real size"));
  const tabs = tabPanels(body);
  const eight = tabs.get("8x");
  const one = tabs.get("1x");
  if (!eight || eight.length !== 1 || !one || one.length !== 1) return all(fail("LAYOUT_CHANGED", "8x/1x tabs not found exactly once"));
  const rows8 = rowsOf(eight[0]!);
  const rows1 = rowsOf(one[0]!);
  if (rows8.length === 0 || rows1.length === 0) return all(fail("LAYOUT_CHANGED", "no data-plan rows in 8x/1x tab"));
  const out = {} as ParseResult;
  for (const g of GPUS) out[g] = readTab(rows8, g) ?? readTab(rows1, g) ?? fail("NO_ROW", `no ${g} row in 8x or 1x`);
  return out;
}

export const lambda: CloudParser = { cloud: "lambda", version: "lambda/1", parse };
