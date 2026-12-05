// One hourly pass: fetch every cloud page once (in parallel), parse, append one line per cloud,
// write the heartbeat. Raw bodies are dropped right after parsing; only sha256 and results stay.

import { CLOUDS, fetchPage, readPage, type CloudId, type FetchOptions } from "@embr/sources";
import { toLine, type ReadingLine, type Store } from "./store";
import { log } from "./log";

export async function runHour(store: Store, opts: FetchOptions & { clouds?: readonly CloudId[] } = {}): Promise<ReadingLine[]> {
  const clouds = opts.clouds ?? CLOUDS;
  const pages = await Promise.all(clouds.map((c) => fetchPage(c, opts)));
  const lines: ReadingLine[] = [];
  for (const p of pages) {
    const results = readPage(p);
    const { body: _drop, ...meta } = p;
    const line = toLine(meta, results, "live");
    store.append(line);
    lines.push(line);
  }
  const summary: Record<string, string> = {};
  for (const l of lines) {
    summary[l.cloud] = l.error
      ? `FETCH_FAILED ${l.error}`
      : (["H100", "H200", "B200"] as const).map((g) => `${g}=${l.results[g].state === "OK" ? l.results[g].value_u : l.results[g].state}`).join(" ");
  }
  const at = Math.floor(Date.now() / 1000);
  store.heartbeat({ last_hourly_at: at, last_hourly_iso: new Date(at * 1000).toISOString(), clouds: summary });
  log(`hourly: ${lines.length} pages, ${lines.filter((l) => !l.error).length} fetched`, summary);
  return lines;
}
