// Read-only access to the archived raw pages (gzip, one per cloud per UTC hour), used as parser test
// inputs and to seed price history. Raw pages are never copied into the repo.
//
// A: index logger   <A>/raw/<YYYY-MM-DD>/<HH>/p_<cloud>.all.gz, metadata in <A>/readings.jsonl
// C: agate-1 backup <C>/raw/<YYYY-MM-DD>/<hour index>/p_<cloud>.gz, metadata in <C>/log/<date>.jsonl
// (hour index = floor(unix seconds / 3600)). When both hold the same (cloud, hour), A wins.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { CLOUD_INFO } from "./clouds";
import { sha256Hex } from "./hash";
import { CLOUDS, type CloudId } from "./types";

const HOME = process.env.HOME ?? "";
export const ARCHIVE_A = process.env.EMBR_ARCHIVE_A ?? join(HOME, ".agate-index-logger/data");
export const ARCHIVE_C =
  process.env.EMBR_ARCHIVE_C ?? join(HOME, ".agate-archive/agate-1-final-2026-12-01/.agate-wall/watcher/production-0");

export interface ArchivedPage {
  cloud: CloudId;
  /** unix seconds of the start of the UTC hour */
  hour: number;
  /** recorded fetch time if known, else the middle of the hour */
  fetched_at: number;
  url: string;
  path: string;
  source: "A" | "C";
  /** sha256 recorded at fetch time, if any */
  recorded_sha256: string | null;
}

export interface LoadedPage extends ArchivedPage {
  body: string;
  sha256: string;
  bytes: number;
}

export function archivesPresent(): { A: boolean; C: boolean } {
  return { A: existsSync(join(ARCHIVE_A, "raw")), C: existsSync(join(ARCHIVE_C, "raw")) };
}

function ls(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

function metaA(): Map<string, { url: string; at: number; sha: string }> {
  const m = new Map<string, { url: string; at: number; sha: string }>();
  const f = join(ARCHIVE_A, "readings.jsonl");
  if (!existsSync(f)) return m;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      const r = JSON.parse(line);
      const x = r.fetches?.find((y: { key?: string }) => y.key === "all") ?? r.fetches?.[0];
      if (!x) continue;
      m.set(`${r.slice_utc}|${r.source}`, { url: x.url, at: x.fetched_at_utc_s, sha: x.sha256 });
    } catch {
      /* skip bad line */
    }
  }
  return m;
}

function metaC(date: string): Map<string, { url: string | null; at: number; sha: string }> {
  const m = new Map<string, { url: string | null; at: number; sha: string }>();
  const f = join(ARCHIVE_C, "log", `${date}.jsonl`);
  if (!existsSync(f)) return m;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      const r = JSON.parse(line);
      m.set(`${r.interval}|${r.sourceId}`, { url: r.location ?? null, at: r.fetchedAt, sha: r.sha256 });
    } catch {
      /* skip */
    }
  }
  return m;
}

/** List every archived page of our clouds, de-duplicated by (cloud, hour), sorted by hour then cloud. */
export function listArchive(opts: { from?: string; to?: string; clouds?: readonly CloudId[] } = {}): ArchivedPage[] {
  const clouds = opts.clouds ?? CLOUDS;
  const inRange = (d: string) => (!opts.from || d >= opts.from) && (!opts.to || d <= opts.to);
  const byKey = new Map<string, ArchivedPage>();

  const rawA = join(ARCHIVE_A, "raw");
  if (existsSync(rawA)) {
    const meta = metaA();
    for (const date of ls(rawA).filter(inRange)) {
      for (const hh of ls(join(rawA, date))) {
        if (!/^\d\d$/.test(hh)) continue;
        const hour = Date.parse(`${date}T${hh}:00:00Z`) / 1000;
        for (const c of clouds) {
          const path = join(rawA, date, hh, `p_${c}.all.gz`);
          if (!existsSync(path)) continue;
          const md = meta.get(`${date}T${hh}|p_${c}`);
          byKey.set(`${c}|${hour}`, {
            cloud: c,
            hour,
            fetched_at: md?.at ?? hour + 1800,
            url: md?.url ?? CLOUD_INFO[c].url,
            path,
            source: "A",
            recorded_sha256: md?.sha ?? null,
          });
        }
      }
    }
  }

  const rawC = join(ARCHIVE_C, "raw");
  if (existsSync(rawC)) {
    for (const date of ls(rawC).filter(inRange)) {
      const meta = metaC(date);
      for (const iv of ls(join(rawC, date))) {
        if (!/^\d+$/.test(iv)) continue;
        const hour = Number(iv) * 3600;
        for (const c of clouds) {
          if (byKey.has(`${c}|${hour}`)) continue;
          const path = join(rawC, date, iv, `p_${c}.gz`);
          if (!existsSync(path)) continue;
          const md = meta.get(`${iv}|p_${c}`);
          byKey.set(`${c}|${hour}`, {
            cloud: c,
            hour,
            fetched_at: md?.at ?? hour + 1800,
            url: md?.url ?? CLOUD_INFO[c].url,
            path,
            source: "C",
            recorded_sha256: md?.sha ?? null,
          });
        }
      }
    }
  }
  const order = new Map(CLOUDS.map((c, i) => [c, i]));
  return [...byKey.values()].sort((a, b) => a.hour - b.hour || order.get(a.cloud)! - order.get(b.cloud)!);
}

export function loadPage(p: ArchivedPage): LoadedPage {
  const bytes = gunzipSync(readFileSync(p.path));
  return { ...p, body: new TextDecoder("utf-8").decode(bytes), sha256: sha256Hex(bytes), bytes: bytes.byteLength };
}

/** Archived page of one cloud for a given "YYYY-MM-DD/HH" (A layout first, then C). */
export function findPage(cloud: CloudId, dateHour: string): ArchivedPage | null {
  const [date, hh] = dateHour.split("/");
  return listArchive({ from: date, to: date, clouds: [cloud] }).find((p) => p.hour === Date.parse(`${date}T${hh}:00:00Z`) / 1000) ?? null;
}
