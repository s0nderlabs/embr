// Verda (formerly DataCrunch): public JSON list of instance types.
// URL: https://api.verda.com/v1/instance-types
// Rule: rows whose `model` is exactly the GPU name (so "B200 CC" confidential rows are excluded),
// currency usd; take the 8-GPU row, else the 1-GPU row; price_per_hour / number_of_gpus,
// cent half up. Several rows of the same size must agree.

import { agree, all, fail, priceReading } from "../parse";
import { GPUS, type CloudParser, type GpuReading, type ParseResult } from "../types";

interface Row {
  model?: unknown;
  currency?: unknown;
  instance_type?: unknown;
  price_per_hour?: unknown;
  gpu?: { number_of_gpus?: unknown };
}

function parse(body: string): ParseResult {
  const head = body.trimStart().slice(0, 1);
  if (head !== "[" && head !== "{") return all(fail("FETCH_FAILED", "not json (parking or error page)"));
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return all(fail("FETCH_FAILED", "invalid json"));
  }
  if (!Array.isArray(data) || data.length === 0) return all(fail("LAYOUT_CHANGED", "json is not a non-empty array"));
  const rows = data as Row[];
  if (!rows.some((r) => r && typeof r === "object" && "instance_type" in r && "price_per_hour" in r))
    return all(fail("LAYOUT_CHANGED", "no instance_type/price_per_hour fields"));

  const out = {} as ParseResult;
  for (const g of GPUS) {
    const mine = rows.filter((r) => r && r.model === g);
    if (mine.length === 0) {
      out[g] = fail("NO_ROW", `no model ${g}`);
      continue;
    }
    const pick = (n: number): GpuReading[] =>
      mine
        .filter((r) => r.gpu && r.gpu.number_of_gpus === n)
        .map((r) => {
          if (String(r.currency ?? "").toLowerCase() !== "usd") return fail("BAD_VALUE", "currency not usd");
          if (typeof r.price_per_hour !== "string" && typeof r.price_per_hour !== "number")
            return fail("BAD_VALUE", "price_per_hour missing");
          return priceReading(String(r.price_per_hour), n);
        });
    const eight = pick(8);
    const one = eight.length ? [] : pick(1);
    const rowsUsed = eight.length ? eight : one;
    if (rowsUsed.length === 0) {
      out[g] = fail("NO_ROW", `no 8x or 1x ${g} row`);
      continue;
    }
    out[g] = agree(rowsUsed, `${g} ${eight.length ? "8x" : "1x"}`);
  }
  return out;
}

export const verda: CloudParser = { cloud: "verda", version: "verda/1", parse };
