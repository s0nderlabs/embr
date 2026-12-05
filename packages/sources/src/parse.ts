// Helpers shared by every cloud parser. Parsers never throw: safeParse wraps each one.

import { centsHalfUpU, inBounds, parseDecimal } from "./money";
import { GPUS, type CloudParser, type GpuId, type GpuReading, type ParseContext, type ParseResult, type ParseState } from "./types";

export function ok(value_u: number): GpuReading {
  return { state: "OK", value_u, reason: "" };
}

export function fail(state: Exclude<ParseState, "OK">, reason: string): GpuReading {
  return { state, value_u: 0, reason };
}

/** same verdict for every GPU (used for whole-page failures) */
export function all(r: GpuReading): ParseResult {
  const out = {} as ParseResult;
  for (const g of GPUS) out[g] = { ...r };
  return out;
}

/**
 * Turn a price string and a GPU count into a per-GPU reading:
 * exact division, cent half up, bounds check.
 */
export function priceReading(raw: string, gpuCount = 1): GpuReading {
  const d = parseDecimal(raw);
  if (!d) return fail("BAD_VALUE", `unreadable price "${raw.slice(0, 40)}"`);
  if (!Number.isInteger(gpuCount) || gpuCount < 1) return fail("BAD_VALUE", `bad gpu count ${gpuCount}`);
  const v = centsHalfUpU(d, gpuCount);
  if (!inBounds(v)) return fail("BAD_VALUE", `price out of range: ${v}`);
  return ok(v);
}

/** When several rows describe the same thing they must agree to the cent, else refuse. */
export function agree(rows: GpuReading[], what: string): GpuReading {
  const good = rows.filter((r) => r.state === "OK");
  if (good.length === 0) return rows[0] ?? fail("NO_ROW", what);
  const v = good[0]!.value_u;
  if (good.some((r) => r.value_u !== v)) return fail("LAYOUT_CHANGED", `rows disagree: ${what}`);
  return good[0]!;
}

/** Run a parser and guarantee a full, well-formed result even if the parser itself throws. */
export function safeParse(p: CloudParser, body: string, ctx?: ParseContext): ParseResult {
  let r: ParseResult;
  try {
    r = p.parse(body, ctx);
  } catch (e) {
    return all(fail("LAYOUT_CHANGED", `parser threw: ${String((e as Error)?.message ?? e).slice(0, 80)}`));
  }
  const out = {} as ParseResult;
  for (const g of GPUS as readonly GpuId[]) {
    const x = r?.[g];
    if (!x || typeof x.state !== "string") out[g] = fail("LAYOUT_CHANGED", "parser returned no verdict");
    else if (x.state === "OK" && (!Number.isSafeInteger(x.value_u) || x.value_u % 10_000 !== 0 || !inBounds(x.value_u)))
      out[g] = fail("BAD_VALUE", "value not on a cent or out of range");
    else out[g] = { state: x.state, value_u: x.state === "OK" ? x.value_u : 0, reason: x.reason ?? "" };
  }
  return out;
}
