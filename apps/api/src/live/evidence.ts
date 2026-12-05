// Evidence files (embr-evidence/1) from the files host, fetched on demand, checked against the
// on-chain evidence hash, and cached by hash. Only verified files feed the cloud panels.
import { verifyEvidence } from "@embr/sources";
import { readFileSync } from "node:fs";
import { isoDate } from "@embr/client/src/format";

export interface EvidenceCloud {
  cloud: string;
  url: string;
  readings: { fetched_at: string; state: string; value_u: number | null }[];
  reads_ok: number;
  day_value_u: number | null;
  carry: "FRESH" | "HELD" | "OUT";
}
export interface EvidenceDoc {
  gpu: string;
  day: string;
  day_id: number;
  clouds: EvidenceCloud[];
  values: number[];
  held_mask: number;
  n: number;
  fresh: number;
  median_u: number;
  status: string;
}

export function evidenceUrl(base: string, gpu: string, day: number, demoSeries?: string | null): string {
  return demoSeries ? `${base}/demo/${demoSeries}/${day}.json` : `${base}/${isoDate(day)}/${gpu}.json`;
}

// A demo index (dH100) replays real seed days: each demo fix carries the evidence hash of the
// real day it replays, so the file that matches the on-chain hash is that real day's file.
const seedDays = new Map<string, Map<string, string>>(); // gpu -> evidence hash -> real day
function seedDayFor(gpu: string, hash: string): string | null {
  let m = seedDays.get(gpu);
  if (!m) {
    m = new Map();
    try {
      const p = new URL(`../../../../packages/sources/seed/${gpu}.json`, import.meta.url).pathname;
      const j = JSON.parse(readFileSync(p, "utf8")) as { points: { day: string; evidence_hash: string }[] };
      for (const pt of j.points) m.set(pt.evidence_hash.toLowerCase(), pt.day);
    } catch {
      /* no seed for this gpu: demo links stay on the /demo path */
    }
    seedDays.set(gpu, m);
  }
  return m.get(hash.toLowerCase()) ?? null;
}

/** Evidence link for a demo fix: the replayed real day's file when the hash is a seed hash. */
export function demoEvidenceUrl(base: string, demoGpu: string, day: number, hash: string, demoSeries: string | null): string {
  const real = demoGpu.replace(/^d/, "");
  const d = seedDayFor(real, hash);
  return d ? `${base}/${d}/${real}.json` : evidenceUrl(base, demoGpu, day, demoSeries);
}

export class EvidenceCache {
  private byHash = new Map<string, EvidenceDoc | null>();
  private inflight = new Map<string, Promise<EvidenceDoc | null>>();
  private failedAt = new Map<string, number>();

  constructor(private readonly f: typeof fetch = fetch) {}

  peek(hash: string): EvidenceDoc | null {
    return this.byHash.get(hash) ?? null;
  }

  /** Fetch + verify. A miss or a mismatch is remembered for 5 minutes so a missing file does
   *  not turn every request into a fetch. */
  async get(url: string, hash: string): Promise<EvidenceDoc | null> {
    if (this.byHash.has(hash)) return this.byHash.get(hash) ?? null;
    const failed = this.failedAt.get(hash);
    if (failed && Date.now() - failed < 300_000) return null;
    let p = this.inflight.get(hash);
    if (!p) {
      p = (async () => {
        try {
          const res = await this.f(url, { signal: AbortSignal.timeout(5_000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const text = await res.text();
          const v = verifyEvidence(text, hash);
          if (!v.ok) throw new Error("hash mismatch");
          const doc = JSON.parse(text) as EvidenceDoc;
          this.byHash.set(hash, doc);
          return doc;
        } catch {
          this.failedAt.set(hash, Date.now());
          return null;
        } finally {
          this.inflight.delete(hash);
        }
      })();
      this.inflight.set(hash, p);
    }
    return p;
  }

  /** Test hook: seed a verified document. */
  put(hash: string, doc: EvidenceDoc): void {
    this.byHash.set(hash, doc);
  }
}
