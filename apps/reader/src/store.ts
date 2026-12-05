// On-disk state of the reader, all under one data dir (EMBR_DATA_DIR):
//
//   days/<YYYY-MM-DD>.jsonl        one line per page read (append only), by UTC day of fetch time
//   carry/<GPU>/<YYYY-MM-DD>.json  the carry state AFTER that day (input to the next day)
//   evidence/<YYYY-MM-DD>/<GPU>.json  the canonical evidence file, exact bytes as published
//   daily/<YYYY-MM-DD>.json        what the daily job did for that day (published, posted, by whom)
//   heartbeat.json                 last hourly run, per-cloud states
//
// Raw page bodies are never stored here: only their sha256 and the parse result.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  CLOUD_INFO,
  dayOfTs,
  GPUS,
  type Carry,
  type CloudId,
  type GpuId,
  type HourReading,
  type PageFetch,
  type ParseResult,
} from "@embr/sources";

export const LINE_VERSION = 1;

/** One stored page read. */
export interface ReadingLine {
  v: number;
  cloud: CloudId;
  url: string;
  fetched_at: number;
  http_status: number;
  bytes: number;
  sha256: string;
  error: string | null;
  parser: string;
  results: ParseResult;
  /** "live" from the hourly loop, "archive" when imported from the logger archive */
  src: "live" | "archive";
}

export function toLine(p: Omit<PageFetch, "body">, results: ParseResult, src: ReadingLine["src"] = "live"): ReadingLine {
  return {
    v: LINE_VERSION,
    cloud: p.cloud,
    url: p.url,
    fetched_at: p.fetched_at,
    http_status: p.http_status,
    bytes: p.bytes,
    sha256: p.sha256,
    error: p.error,
    parser: CLOUD_INFO[p.cloud].parser.version,
    results,
    src,
  };
}

/** The evidence row of a stored line for one GPU (same fields as @embr/sources hourReading). */
export function lineReading(l: ReadingLine, gpu: GpuId): HourReading {
  const r = l.results[gpu];
  return { fetched_at: l.fetched_at, url: l.url, sha256: l.sha256, parser: l.parser, state: r.state, value_u: r.value_u };
}

function writeAtomic(path: string, data: string | Uint8Array) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

/** write-then-rename, so a reader never sees a torn file */
export const writeAtomicFile = writeAtomic;

export class Store {
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  dayFile(day: string) {
    return join(this.dir, "days", `${day}.jsonl`);
  }

  append(line: ReadingLine) {
    const f = this.dayFile(dayOfTs(line.fetched_at));
    mkdirSync(dirname(f), { recursive: true });
    appendFileSync(f, JSON.stringify(line) + "\n");
  }

  lines(day: string): ReadingLine[] {
    const f = this.dayFile(day);
    if (!existsSync(f)) return [];
    const out: ReadingLine[] = [];
    for (const s of readFileSync(f, "utf8").split("\n")) {
      if (!s.startsWith("{")) continue;
      try {
        out.push(JSON.parse(s) as ReadingLine);
      } catch {
        /* a torn last line after a crash: skip it */
      }
    }
    return out;
  }

  /** true when `cloud` already has a stored read in the UTC hour starting at `hour` */
  hasHour(day: string, hour: number, cloud?: CloudId): boolean {
    return this.lines(day).some((l) => l.fetched_at >= hour && l.fetched_at < hour + 3600 && (!cloud || l.cloud === cloud));
  }

  /** readings[gpu][cloud] for one UTC day, from the stored lines */
  readings(day: string): Record<GpuId, Partial<Record<CloudId, HourReading[]>>> {
    const out = { H100: {}, H200: {}, B200: {} } as Record<GpuId, Partial<Record<CloudId, HourReading[]>>>;
    for (const l of this.lines(day)) for (const g of GPUS) (out[g][l.cloud] ??= []).push(lineReading(l, g));
    return out;
  }

  days(): string[] {
    const d = join(this.dir, "days");
    if (!existsSync(d)) return [];
    return readdirSync(d)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
      .map((f) => f.slice(0, 10))
      .sort();
  }

  carryFile(gpu: GpuId, day: string) {
    return join(this.dir, "carry", gpu, `${day}.json`);
  }

  /** carry state after `day`, or null when that day was never computed */
  carryAfter(gpu: GpuId, day: string): Carry | null {
    const f = this.carryFile(gpu, day);
    if (!existsSync(f)) return null;
    return (JSON.parse(readFileSync(f, "utf8")) as { carry: Carry }).carry;
  }

  saveCarry(gpu: GpuId, day: string, carry: Carry) {
    writeAtomic(this.carryFile(gpu, day), JSON.stringify({ gpu, day, carry }, null, 1));
  }

  /** latest day <= `before` with a stored carry for this GPU */
  lastCarryDay(gpu: GpuId, before: string): string | null {
    const d = join(this.dir, "carry", gpu);
    if (!existsSync(d)) return null;
    const days = readdirSync(d)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .map((f) => f.slice(0, 10))
      .filter((x) => x <= before)
      .sort();
    return days[days.length - 1] ?? null;
  }

  evidenceFile(day: string, gpu: GpuId) {
    return join(this.dir, "evidence", day, `${gpu}.json`);
  }

  saveEvidence(day: string, gpu: GpuId, text: string) {
    writeAtomic(this.evidenceFile(day, gpu), text);
  }

  evidence(day: string, gpu: GpuId): string | null {
    const f = this.evidenceFile(day, gpu);
    return existsSync(f) ? readFileSync(f, "utf8") : null;
  }

  dailyFile(day: string) {
    return join(this.dir, "daily", `${day}.json`);
  }

  daily(day: string): DailyRecord | null {
    const f = this.dailyFile(day);
    return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as DailyRecord) : null;
  }

  saveDaily(rec: DailyRecord) {
    writeAtomic(this.dailyFile(rec.day), JSON.stringify(rec, null, 1));
  }

  /** latest day whose daily job finished (done: true) */
  lastDailyDone(): string | null {
    const d = join(this.dir, "daily");
    if (!existsSync(d)) return null;
    const days = readdirSync(d)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .map((f) => f.slice(0, 10))
      .sort()
      .reverse();
    for (const x of days) if (this.daily(x)?.done) return x;
    return null;
  }

  heartbeat(hb: Record<string, unknown>) {
    writeAtomic(join(this.dir, "heartbeat.json"), JSON.stringify(hb, null, 1));
  }
}

export interface GpuDaily {
  gpu: GpuId;
  evidence_hash: string | null;
  median_u: number | null;
  status: string;
  action: "POST" | "CARRY";
  values: number[];
  held_mask: number;
  published: "stored" | "unchanged" | "failed" | "skipped" | null;
  /** what ended up on-chain for this day */
  onchain: "cre" | "posted" | "carried" | "already" | "pending" | "failed" | "skipped" | null;
  signature: string | null;
  note: string;
}

export interface DailyRecord {
  day: string;
  started_at: number;
  finished_at: number | null;
  done: boolean;
  gpus: Partial<Record<GpuId, GpuDaily>>;
}
