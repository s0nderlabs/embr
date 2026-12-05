// Hyperstack: public GPU pricing page.
// URL: https://www.hyperstack.cloud/gpu-pricing
//
// The "On-Demand GPU Pricing" card lists one row per GPU model with a per-GPU hourly price
// ("NVIDIA H100 SXM ... $3.84"). The section runs from that heading to the next "... Pricing"
// heading (Reservation Pricing), so reserved and spot prices are never read. The Dec 2026 page
// prints the card twice (desktop table and mobile list); every copy must agree.
// Rows read: "NVIDIA H100 SXM", "NVIDIA H200 SXM", "NVIDIA B200" (PCIe / NVLink H100 variants are
// different products and ignored).

import { agree, all, fail, priceReading } from "../parse";
import { MONEY_TOKEN, looksLikeHtml, textOf, textTokens } from "../text";
import { GPUS, type CloudParser, type GpuId, type ParseResult } from "../types";

const NAMES: Record<GpuId, string> = {
  H100: "NVIDIA H100 SXM",
  H200: "NVIDIA H200 SXM",
  B200: "NVIDIA B200",
};

function onDemandSection(body: string): string | null | "many" {
  const heads = [...body.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ at: m.index!, text: textOf(m[2]!) }));
  const starts = heads.filter((h) => /^On-Demand GPU Pricing$/i.test(h.text));
  if (starts.length === 0) return null;
  if (starts.length > 1) return "many";
  const start = starts[0]!;
  const end = heads.find((h) => h.at > start.at && /Pricing/i.test(h.text));
  return body.slice(start.at, end ? end.at : body.length);
}

function parse(body: string): ParseResult {
  if (!looksLikeHtml(body, 50_000)) return all(fail("FETCH_FAILED", "not an html page of real size"));
  const sec = onDemandSection(body);
  if (sec === null) return all(fail("LAYOUT_CHANGED", "no 'On-Demand GPU Pricing' heading"));
  if (sec === "many") return all(fail("LAYOUT_CHANGED", "more than one 'On-Demand GPU Pricing' heading"));

  const tok = textTokens(sec);
  const pairs: { name: string; price: string | null }[] = [];
  for (let i = 0; i < tok.length; i++) {
    let name: string | null = null;
    let next = i + 1;
    if (tok[i] === "NVIDIA" && i + 1 < tok.length) {
      name = `NVIDIA ${tok[i + 1]}`;
      next = i + 2;
    } else if (tok[i]!.startsWith("NVIDIA ")) name = tok[i]!;
    if (!name) continue;
    let price: string | null = null;
    for (let j = next; j < Math.min(tok.length, next + 8); j++) {
      if (tok[j]!.startsWith("NVIDIA")) break;
      if (MONEY_TOKEN.test(tok[j]!)) {
        price = tok[j]!;
        break;
      }
    }
    pairs.push({ name, price });
    i = next - 1;
  }
  if (pairs.length === 0) return all(fail("LAYOUT_CHANGED", "no NVIDIA rows in on-demand section"));

  const out = {} as ParseResult;
  for (const g of GPUS) {
    const mine = pairs.filter((p) => p.name === NAMES[g]);
    if (mine.length === 0) {
      out[g] = fail("NO_ROW", `no ${NAMES[g]} row`);
      continue;
    }
    const readings = mine.map((p) => (p.price === null ? fail("NOT_RENTABLE", "row has no price") : priceReading(p.price, 1)));
    const bad = readings.find((r) => r.state !== "OK");
    out[g] = bad ?? agree(readings, `${g} copies`);
  }
  return out;
}

export const hyperstack: CloudParser = { cloud: "hyperstack", version: "hyperstack/1", parse };
