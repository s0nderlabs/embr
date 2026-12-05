// Reads an embr GpuIndex from devnet and prints its state and the ring slot of a day.
//   bun scripts/read-fix.ts --gpu dH100 [--day N]     (default day: next_day - 1)
//   bun scripts/read-fix.ts --gpu dH100 --latest      (latest posted day + its public evidence file)
//
// --latest prints the latest posted day, its value, status, evidence hash and the URL of the public
// evidence file whose sha256 must equal that hash. A demo index (dH100) replays real seed days, so
// its file is the replayed real day's file, found by matching the on-chain hash against
// packages/sources/seed/<gpu>.json (the same lookup as the API's demoEvidenceUrl).
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { FILES_BASE, connection, decodeGpuIndex, gpuPda } from "./common";

const { values: a } = parseArgs({
  options: { gpu: { type: "string", default: "H100" }, day: { type: "string" }, latest: { type: "boolean", default: false } },
});
const pda = gpuPda(a.gpu!);
const info = await connection().getAccountInfo(pda, "confirmed");
if (!info) throw new Error(`no GpuIndex ${pda.toBase58()}`);
const g = decodeGpuIndex(info.data);
const STATUS = ["FULL", "DEGRADED", "DEMO", "CARRIED"];
const EVIDENCE = `${FILES_BASE}/evidence`;
const isoDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

/** Real day (YYYY-MM-DD) of the seed point whose evidence hash matches, or null. */
function seedDay(gpu: string, hash: string): string | null {
  const p = new URL(`../../../../packages/sources/seed/${gpu}.json`, import.meta.url).pathname;
  if (!existsSync(p)) return null;
  const j = JSON.parse(readFileSync(p, "utf8")) as { points: { day: string; evidence_hash: string }[] };
  return j.points.find((pt) => pt.evidence_hash.toLowerCase() === hash.toLowerCase())?.day ?? null;
}

if (a.latest) {
  const day = g.nextDay - 1;
  const s = g.slot(day);
  if (!g.hasFirst || s.day !== day) {
    console.log(JSON.stringify({ gpu: g.gpuId, gpuIndex: pda.toBase58(), latest: null, note: "no fix posted yet" }, null, 2));
    process.exit(0);
  }
  const demo = g.demo !== 0 || g.gpuId.startsWith("d");
  let url: string | null;
  let replays: string | null = null;
  if (demo) {
    const real = g.gpuId.replace(/^d/, "");
    replays = seedDay(real, s.evidenceHash);
    url = replays ? `${EVIDENCE}/${replays}/${real}.json` : null;
  } else {
    url = `${EVIDENCE}/${isoDay(day)}/${g.gpuId}.json`;
  }
  console.log(JSON.stringify({
    gpu: g.gpuId, gpuIndex: pda.toBase58(), demo,
    day, date: isoDay(day), ...(demo ? { replays } : {}),
    value: s.value, usd: (s.value / 1e6).toFixed(2), status: STATUS[s.status], cre: (s.flags & 2) !== 0,
    postedIso: new Date(s.postedTs * 1000).toISOString(),
    evidenceHash: s.evidenceHash,
    evidenceUrl: url ?? "not found: hash matches no seed day (demo file is under /evidence/demo/)",
  }, null, 2));
  process.exit(0);
}

const day = a.day ? Number(a.day) : g.nextDay - 1;
const s = g.slot(day);
console.log(JSON.stringify({
  gpuIndex: pda.toBase58(), gpuId: g.gpuId, nextDay: g.nextDay, hasFirst: g.hasFirst, firstDay: g.firstDay, lastValue: g.lastValue,
  daySecs: g.daySecs, epochDay: g.epochDay, methodHash: g.methodHash,
  slot: s.day === day ? { ...s, statusName: STATUS[s.status], cre: (s.flags & 2) !== 0, late: (s.flags & 1) !== 0, postedIso: new Date(s.postedTs * 1000).toISOString() } : `no fix for day ${day} in the ring`,
}, null, 2));
