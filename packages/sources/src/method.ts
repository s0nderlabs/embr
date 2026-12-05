// The method object: everything that decides a fix value, in one canonical JSON document.
// method_hash = sha256(canonical(method)). Changing a cloud, a panel, a rule, a constant or a
// parser version makes a new method (bump METHOD_ID) and a new hash; the hash goes on-chain in
// each GpuIndex (register_gpu.method_hash) and into every evidence file.

import { hashOf } from "./canonical";
import { CLOUD_INFO, EXCLUDED, PANELS, USER_AGENT } from "./clouds";
import { FETCH_TIMEOUT_MS } from "./fetch";
import { DEGRADED_FRESH, FULL_FRESH, HOLD_DAYS, MIN_READS } from "./formula";
import { P_MAX_U, P_MIN_U, U } from "./money";
import { CLOUDS, GPUS } from "./types";

export const METHOD_ID = "embr-method/1";

export function methodObject() {
  const clouds: Record<string, { name: string; url: string; parser: string; rule: string }> = {};
  for (const c of CLOUDS) {
    const i = CLOUD_INFO[c];
    clouds[c] = { name: i.name, url: i.url, parser: i.parser.version, rule: i.rule };
  }
  const gpus: Record<string, string[]> = {};
  for (const g of GPUS) gpus[g] = [...PANELS[g]];
  return {
    id: METHOD_ID,
    name: "embr daily GPU-hour price",
    unit: { what: "USD per GPU-hour", base_units_per_usd: U },
    gpus,
    clouds,
    excluded: [...EXCLUDED],
    rules: {
      inputs: "posted on-demand list prices in USD; 8-GPU row else 1-GPU row; instance price / GPU count; cent half up",
      bounds_u: { min: P_MIN_U, max: P_MAX_U },
      effective_date: "a price shown as valid from date X counts from 00:00 UTC of X",
      day: "UTC calendar day; readings are assigned to the UTC hour and day of their fetch time",
      reading: "one GET per cloud page per UTC hour; per hour the first OK reading counts, else the first reading",
      fetch: { user_agent: USER_AGENT, timeout_ms: FETCH_TIMEOUT_MS, retries: 1, failed_body: "not the page (non-JSON, parking, error, empty) = FETCH_FAILED" },
      min_reads: MIN_READS,
      day_price: "cent(floor(sum / count)) of the cloud's OK hourly readings that day, when count >= min_reads; the cloud is FRESH",
      hold_days: HOLD_DAYS,
      held: "a cloud without a day price keeps its last day price for up to hold_days days (HELD), then is OUT",
      median: "values = FRESH and HELD cloud values; sort; odd count: middle; even count: floor mean of the two middles; then cent half up",
      cent: "round half up to a whole cent (10000 base units)",
      held_mask: "sent with values: bit i set means values[i] is a HELD value; at most 16 values",
      status: {
        full_min_fresh: FULL_FRESH,
        degraded_min_fresh: DEGRADED_FRESH,
        fresh: "FRESH count = n - popcount(held_mask); the program derives status from it the same way",
        demo: "fewer than degraded_min_fresh FRESH clouds: no value is posted, yesterday's fix is carried",
      },
    },
  };
}

export type Method = ReturnType<typeof methodObject>;

export function methodHash(): string {
  return hashOf(methodObject());
}
