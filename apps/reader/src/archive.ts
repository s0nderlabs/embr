// Import archived hourly pages (the Mac logger archive ~/.agate-index-logger/data/raw and the
// agate-1 backup, read through @embr/sources listArchive/loadPage) into the reader's store as
// ordinary reading lines (src "archive"), so a backfilled day is computed exactly like a live one.
// Pages already present for (cloud, hour) are skipped, so the import is idempotent.

import { CLOUD_INFO, dayOfTs, listArchive, loadPage, safeParse } from "@embr/sources";
import { toLine, type Store } from "./store";

export interface ImportResult {
  pages: number;
  added: number;
  skipped: number;
  days: string[];
}

export function importArchive(store: Store, from: string, to: string): ImportResult {
  const pages = listArchive({ from, to });
  const have = new Map<string, Set<string>>();
  const seen = (day: string) => {
    let s = have.get(day);
    if (!s) {
      s = new Set(store.lines(day).map((l) => `${l.cloud}|${Math.floor(l.fetched_at / 3600)}`));
      have.set(day, s);
    }
    return s;
  };
  let added = 0;
  let skipped = 0;
  const days = new Set<string>();
  for (const p of pages) {
    const day = dayOfTs(p.fetched_at);
    const key = `${p.cloud}|${Math.floor(p.fetched_at / 3600)}`;
    const s = seen(day);
    if (s.has(key)) {
      skipped++;
      continue;
    }
    const page = loadPage(p);
    const results = safeParse(CLOUD_INFO[p.cloud].parser, page.body, { at: p.fetched_at });
    store.append(
      toLine(
        { cloud: p.cloud, url: p.url, fetched_at: p.fetched_at, http_status: 200, bytes: page.bytes, sha256: page.sha256, error: null },
        results,
        "archive",
      ),
    );
    s.add(key);
    days.add(day);
    added++;
  }
  return { pages: pages.length, added, skipped, days: [...days].sort() };
}
