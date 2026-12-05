// Pure parts of the daily judging-week check (ops/daily/check.ts): every verdict is computed here
// from data the caller already fetched, so the tests run without a network.
//
// Status per check: PASS, WAIT (nothing is due yet, e.g. before the first real fix), WARN (worth a
// look, not broken) and FAIL (broken or could not be checked). Only FAIL fails the run.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { verifyEvidence as recompute } from "../../apps/cre/embr-fix/verify";
import { verifyEvidence as hashCheck } from "../../packages/sources/src/evidence";
import { heldCount } from "../../packages/sources/src/formula";
import type { GpuId } from "../../packages/sources/src/types";

export type Status = "PASS" | "WAIT" | "WARN" | "FAIL";
export interface CheckResult {
  /** short id, e.g. "fix:H100", "sol:agent-gas" (the alert id is alertId(id)) */
  id: string;
  status: Status;
  text: string;
  data?: Record<string, unknown>;
}

export const DAY = 86_400;
export const FIX_STATUS = ["FULL", "DEGRADED", "DEMO", "CARRIED"] as const;
export const FLAG_LATE = 1;
export const FLAG_CRE = 2;
export const DEFAULT_KEY = "11111111111111111111111111111111";
/** Phoenix MarketStatus (packages/phoenix/src/constants.ts) */
export const MARKET_ACTIVE = 1;
export const MARKET_TOMBSTONED = 5;

export const isoDay = (id: number) => new Date(id * DAY * 1000).toISOString().slice(0, 10);
export const isoTs = (t: number) => new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
export const usd = (u: number | bigint) => `$${(Number(u) / 1e6).toFixed(2)}`;
export const alertId = (id: string) => `DAILY_${id.replace(/[^A-Za-z0-9]+/g, "_").toUpperCase()}`;
export const toHex = (b: object) => Array.from(b as ArrayLike<number>, (x) => x.toString(16).padStart(2, "0")).join(""); // also takes kit read-only bytes

// ------------------------------------------------------------------ 1. real GPU fixes

/** One ring slot as the check needs it (the generated Fix type, numbers only). */
export interface SlotView {
  day: number;
  value: number;
  status: number;
  flags: number;
  n: number;
  fresh: number;
  postedTs: number;
  evidenceHash: string;
}

export type FixStage =
  | { kind: "before-first"; day: number }
  | { kind: "not-posted"; day: number; late: boolean; creMissed: boolean }
  | { kind: "posted"; day: number };

/**
 * Where yesterday's (UTC) fix stands. Due by `lateAfterMin` minutes after midnight UTC on D+1
 * (02:00, like the alert checker's FIX_LATE); CRE posts at 00:45 and the standby at 01:30, so a
 * missing fix after `creAfterMin` (01:00) means the CRE lane missed it.
 */
export function fixStage(now: number, idx: { firstDay: number; nextDay: number }, lateAfterMin: number, creAfterMin: number): FixStage {
  const today = Math.floor(now / DAY);
  const d = today - 1;
  if (d < idx.firstDay) return { kind: "before-first", day: d };
  if (idx.nextDay > d) return { kind: "posted", day: d };
  const min = Math.floor((now - today * DAY) / 60);
  return { kind: "not-posted", day: idx.nextDay, late: min >= lateAfterMin || idx.nextDay < d, creMissed: min >= creAfterMin };
}

export interface Fetched {
  /** HTTP status, 0 when the request failed */
  status: number;
  text?: string;
  /** the files worker's x-embr-sha256 header, when sent */
  header?: string | null;
  error?: string;
}

/** Stage verdicts that need no evidence (before the first day, not posted). */
export function evalFixStage(gpu: string, st: FixStage, firstDay: number): CheckResult | null {
  const id = `fix:${gpu}`;
  if (st.kind === "before-first")
    return {
      id,
      status: "WAIT",
      text: `${gpu}: not posted yet: yesterday ${isoDay(st.day)} is before the first real day ${isoDay(firstDay)} (first fix lands ~00:45 UTC ${isoDay(firstDay + 1)})`,
      data: { day: st.day, firstDay },
    };
  if (st.kind === "not-posted") {
    if (st.late)
      return { id, status: "FAIL", text: `${gpu}: no fix for ${isoDay(st.day)} on chain and it was due by 02:00 UTC ${isoDay(st.day + 1)} (CRE 00:45 and standby 01:30 both missed)`, data: { day: st.day } };
    return {
      id,
      status: st.creMissed ? "WARN" : "WAIT",
      text: st.creMissed
        ? `${gpu}: not posted yet for ${isoDay(st.day)}: CRE (00:45) missed it, the standby posts at 01:30, due by 02:00 UTC`
        : `${gpu}: not posted yet for ${isoDay(st.day)} (CRE posts at 00:45 UTC, due by 02:00)`,
      data: { day: st.day },
    };
  }
  return null;
}

/**
 * A posted real fix: the evidence file's sha256 must equal the on-chain hash (and the worker's
 * x-embr-sha256 header), and recomputing the day from the file's own hourly readings with the
 * method code (apps/cre/embr-fix/verify.ts -> packages/sources computeDay) must give the on-chain
 * value, status, n and fresh. The previous day's file proves HELD values (404 = none).
 */
export function evalPostedFix(a: { gpu: GpuId; slot: SlotView; methodHash: string; ev: Fetched; prev: Fetched | null }): CheckResult {
  const { gpu, slot } = a;
  const id = `fix:${gpu}`;
  const date = isoDay(slot.day);
  const writer = slot.flags & FLAG_CRE ? "CRE" : "standby";
  const statusName = FIX_STATUS[slot.status] ?? String(slot.status);
  const data: Record<string, unknown> = { day: slot.day, date, value: slot.value, status: statusName, writer, postedTs: slot.postedTs, evidenceHash: slot.evidenceHash };
  const head = `${gpu} ${date}: ${usd(slot.value)} ${statusName} by ${writer}`;
  if (slot.status === 3) return { id, status: "WARN", text: `${head}: CARRIED (fewer than 3 fresh clouds or a missed post); no evidence to recompute`, data };
  if (a.ev.status !== 200 || a.ev.text === undefined) return { id, status: "FAIL", text: `${head}: evidence file not served (http ${a.ev.status}${a.ev.error ? `, ${a.ev.error}` : ""})`, data };
  const h = hashCheck(a.ev.text, slot.evidenceHash);
  data.fileHash = h.hash;
  if (h.hash !== slot.evidenceHash) return { id, status: "FAIL", text: `${head}: evidence sha256 ${h.hash.slice(0, 12)} != on-chain ${slot.evidenceHash.slice(0, 12)}`, data };
  if (!h.canonical) return { id, status: "FAIL", text: `${head}: evidence file is not canonical JSON`, data };
  if (a.ev.header && a.ev.header.toLowerCase() !== h.hash) return { id, status: "FAIL", text: `${head}: x-embr-sha256 header ${a.ev.header.slice(0, 12)} != file ${h.hash.slice(0, 12)}`, data };
  let prevText: string | null = null;
  if (a.prev) {
    if (a.prev.status === 200 && a.prev.text !== undefined) prevText = a.prev.text;
    else if (a.prev.status !== 404) return { id, status: "FAIL", text: `${head}: previous day's evidence not readable (http ${a.prev.status}); HELD values cannot be proven`, data };
  }
  let v: ReturnType<typeof recompute>;
  try {
    v = recompute(a.ev.text, { gpu, day: date, methodHash: a.methodHash }, prevText);
  } catch (e) {
    return { id, status: "FAIL", text: `${head}: RECOMPUTE MISMATCH: ${(e as Error).message}`, data };
  }
  data.recomputed = { median_u: v.median_u, status: v.status, n: v.values.length, held_mask: v.held_mask, holds: v.holds };
  const diffs: string[] = [];
  if (v.seeded) diffs.push("the file is marked seeded (history), not a live day");
  if (v.median_u !== slot.value) diffs.push(`value ${v.median_u === null ? "none" : usd(v.median_u)} != on-chain ${usd(slot.value)}`);
  if (v.status !== statusName) diffs.push(`status ${v.status} != on-chain ${statusName}`);
  if (v.values.length !== slot.n) diffs.push(`n ${v.values.length} != on-chain ${slot.n}`);
  const fresh = v.values.length - heldCount(v.held_mask);
  if (fresh !== slot.fresh) diffs.push(`fresh ${fresh} != on-chain ${slot.fresh}`);
  if (diffs.length) return { id, status: "FAIL", text: `${head}: RECOMPUTE MISMATCH: ${diffs.join("; ")}`, data };
  const late = slot.flags & FLAG_LATE;
  return {
    id,
    status: late ? "WARN" : "PASS",
    text: `${head}: hash ok, RECOMPUTE MATCH (${v.values.length} values, ${fresh} fresh, holds ${v.holds})${late ? ", posted LATE (after the grace window)" : ""}`,
    data,
  };
}

// ------------------------------------------------------------------ 2. demo index dH100

export function evalDemoFresh(gpu: string, postedTs: number[], now: number, staleSecs: number): CheckResult {
  const last = postedTs.reduce((m, t) => (t > m ? t : m), 0);
  const age = now - last;
  const data = { lastPostedTs: last, ageSecs: last ? age : null };
  if (!last) return { id: "demo:fresh", status: "FAIL", text: `${gpu}: no fix ever posted`, data };
  if (age > staleSecs) return { id: "demo:fresh", status: "FAIL", text: `${gpu}: last fix ${Math.round(age / 60)} min ago (${isoTs(last)}), limit ${Math.round(staleSecs / 60)} min: the keeper's demo clock is not posting`, data };
  return { id: "demo:fresh", status: "PASS", text: `${gpu}: last fix ${Math.round(age / 60)} min ago`, data };
}

export interface SeriesView {
  address: string;
  month: number;
  label: string;
  longMarket: string;
  shortMarket: string;
  /** stored k, synced k (what the program sees now), n */
  k: number;
  syncedK: number;
  n: number;
  /** Phoenix status of each market (null = account gone) */
  longStatus: number | null;
  shortStatus: number | null;
  /** keeper's leftover Long / Short tokens (base units) */
  keeperLong: bigint;
  keeperShort: bigint;
  /** unix time the month's last day ends on the demo clock */
  endTs: number;
}

export function evalDemoMonth(gpu: string, curMonth: number, curLabel: string, series: SeriesView[]): CheckResult {
  const s = series.find((x) => x.month === curMonth);
  const id = "demo:month";
  if (!s) return { id, status: "FAIL", text: `${gpu}: no series listed for the live demo month ${curLabel}`, data: { month: curMonth } };
  const data = { month: curMonth, label: curLabel, series: s.address, longMarket: s.longMarket, shortMarket: s.shortMarket, k: s.syncedK, n: s.n };
  if (s.longMarket === DEFAULT_KEY || s.shortMarket === DEFAULT_KEY) return { id, status: "FAIL", text: `${gpu} ${curLabel}: Phoenix markets not set on the series`, data };
  const bad = [
    ["Long", s.longStatus],
    ["Short", s.shortStatus],
  ].filter(([, st]) => st !== MARKET_ACTIVE);
  if (bad.length)
    return { id, status: "FAIL", text: `${gpu} ${curLabel}: market not active (${bad.map(([n, st]) => `${n} ${st === null ? "missing" : `status ${st}`}`).join(", ")})`, data };
  return { id, status: "PASS", text: `${gpu} ${curLabel}: live, day ${s.syncedK}/${s.n}, both Phoenix markets set and active`, data };
}

/** Every month before the live one must be final, both markets tombstoned and the keeper's tokens settled, `dueSecs` after it ended. */
export function evalDemoRoll(gpu: string, curMonth: number, series: SeriesView[], now: number, dueSecs: number): CheckResult {
  const id = "demo:roll";
  const past = series.filter((s) => s.month < curMonth).sort((a, b) => a.month - b.month);
  if (!past.length) return { id, status: "WAIT", text: `${gpu}: no finished month yet`, data: { months: [] } };
  const gone = (st: number | null) => st === null || st === MARKET_TOMBSTONED;
  const rows = past.map((s) => {
    const missing: string[] = [];
    if (s.syncedK < s.n) missing.push(`not final (k ${s.syncedK}/${s.n})`);
    if (!gone(s.longStatus) || !gone(s.shortStatus)) missing.push("market not tombstoned");
    if (s.keeperLong >= 100n || s.keeperShort >= 100n) missing.push("keeper tokens not settled");
    return { s, missing, due: now >= s.endTs + dueSecs };
  });
  const data = { months: rows.map((r) => ({ label: r.s.label, series: r.s.address, rolled: r.missing.length === 0, missing: r.missing })) };
  const late = rows.filter((r) => r.missing.length && r.due);
  const rolling = rows.filter((r) => r.missing.length && !r.due);
  const done = rows.length - late.length - rolling.length;
  if (late.length)
    return { id, status: "FAIL", text: `${gpu}: ${late.map((r) => `${r.s.label} ${r.missing.join(", ")}`).join("; ")} (due ${Math.round(dueSecs / 60)} min after month end)`, data };
  if (rolling.length) return { id, status: "PASS", text: `${gpu}: ${done} past month(s) rolled, ${rolling.map((r) => r.s.label).join(", ")} rolling (not due yet)`, data };
  return { id, status: "PASS", text: `${gpu}: all ${done} past month(s) rolled (final, markets tombstoned, settled): ${past.map((s) => s.label).join(", ")}`, data };
}

// ------------------------------------------------------------------ 3. program

/** expected executable hash: executable-hash.txt in the newest commit dir under ~/.cache/embr/verify */
export function newestVerifiedHash(dir: string): { commit: string; hash: string } | null {
  let best: { commit: string; hash: string; mtime: number } | null = null;
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  for (const n of names) {
    const f = join(dir, n, "executable-hash.txt");
    try {
      const mtime = statSync(f).mtimeMs;
      if (!best || mtime > best.mtime) best = { commit: n, hash: "", mtime };
    } catch {
      // not a build dir
    }
  }
  if (!best) return null;
  const hash = readFileSync(join(dir, best.commit, "executable-hash.txt"), "utf8").trim();
  return /^[0-9a-f]{64}$/.test(hash) ? { commit: best.commit, hash } : null;
}

export function evalProgramHash(expected: { commit: string; hash: string } | null, run: { code: number; out: string }): CheckResult {
  const id = "program:hash";
  if (!expected) return { id, status: "FAIL", text: "no verified build hash under ~/.cache/embr/verify (run ops/verify/freeze-build.sh)" };
  const have = /deployed program hash ([0-9a-f]{64})/.exec(run.out)?.[1] ?? null;
  const data = { commit: expected.commit, expected: expected.hash, deployed: have };
  if (run.code === 0 && have === expected.hash) return { id, status: "PASS", text: `embr on devnet = verified build ${expected.commit.slice(0, 7)} (${expected.hash.slice(0, 12)})`, data };
  if (have) return { id, status: "FAIL", text: `embr on devnet hash ${have.slice(0, 12)} != verified build ${expected.commit.slice(0, 7)} ${expected.hash.slice(0, 12)}`, data };
  return { id, status: "FAIL", text: `could not hash the deployed program: ${run.out.trim().split("\n").pop()?.slice(0, 200) ?? "no output"}`, data };
}

export const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

export function evalResolveDeployed(programId: string, prog: { owner: string; programData: string | null } | null, data: { bytes: number } | null): CheckResult {
  const id = "resolve:deployed";
  if (!prog) return { id, status: "FAIL", text: `embr-resolve ${programId} is not deployed (no account)` };
  if (prog.owner !== UPGRADEABLE_LOADER || !prog.programData) return { id, status: "FAIL", text: `embr-resolve ${programId}: not an upgradeable program (owner ${prog.owner})` };
  if (!data || data.bytes <= 45) return { id, status: "FAIL", text: `embr-resolve ${programId}: program data ${prog.programData} missing or empty (closed?)` };
  return { id, status: "PASS", text: `embr-resolve deployed (${programId.slice(0, 8)}, ${data.bytes - 45} bytes of program data)`, data: { programId, programData: prog.programData } };
}

// ------------------------------------------------------------------ 4. balances and endpoints

export function evalSol(name: string, pubkey: string, sol: number, min: number): CheckResult {
  const id = `sol:${name}`;
  const data = { pubkey, sol, min };
  if (sol < min) return { id, status: "FAIL", text: `${name} ${pubkey}: ${sol.toFixed(4)} SOL, below ${min} SOL: top it up on devnet`, data };
  if (sol < 2 * min) return { id, status: "WARN", text: `${name}: ${sol.toFixed(4)} SOL, under 2x the ${min} SOL minimum`, data };
  return { id, status: "PASS", text: `${name}: ${sol.toFixed(4)} SOL`, data };
}

export function evalApiHealth(r: { status: number; json: unknown; error?: string }): CheckResult {
  const id = "api:health";
  const j = (r.json ?? {}) as { ok?: boolean; mock?: boolean; chain?: { initialized?: boolean } };
  if (r.status !== 200 || j.ok !== true) return { id, status: "FAIL", text: `/health not ok (http ${r.status}${r.error ? `, ${r.error}` : ""}, ok=${String(j.ok)})` };
  if (j.mock === true) return { id, status: "FAIL", text: "/health answers from the MOCK engine, not the live chain" };
  if (j.chain && j.chain.initialized === false) return { id, status: "FAIL", text: "/health: chain not initialized" };
  return { id, status: "PASS", text: "/health ok (live)" };
}

export function evalApiConfig(r: { status: number; json: unknown; error?: string }, want: { programId: string; usdMint: string }): CheckResult {
  const id = "api:config";
  const j = (r.json ?? {}) as { programId?: string; usdMint?: string; cluster?: string };
  if (r.status !== 200) return { id, status: "FAIL", text: `/v1/config http ${r.status}${r.error ? ` (${r.error})` : ""}` };
  const diffs: string[] = [];
  if (j.programId !== want.programId) diffs.push(`programId ${j.programId}`);
  if (j.usdMint !== want.usdMint) diffs.push(`usdMint ${j.usdMint}`);
  if (j.cluster !== "devnet") diffs.push(`cluster ${j.cluster}`);
  if (diffs.length) return { id, status: "FAIL", text: `/v1/config answers but differs: ${diffs.join(", ")}` };
  return { id, status: "PASS", text: "/v1/config ok (devnet, program and tUSD match)" };
}

export function evalMcp(url: string, r: { status: number; error?: string }): CheckResult {
  const id = "mcp:auth";
  if (r.status === 401) return { id, status: "PASS", text: `agent MCP answers 401 without a token` };
  return { id, status: "FAIL", text: `agent MCP ${url} without a token: http ${r.status}${r.error ? ` (${r.error})` : ""}, expected 401` };
}

// ------------------------------------------------------------------ report

export function failedWith(id: string, e: unknown): CheckResult {
  return { id, status: "FAIL", text: `${id}: could not check: ${String((e as Error)?.message ?? e).slice(0, 200)}` };
}

export interface RunRecord {
  ts: string;
  host: string;
  ok: boolean;
  counts: Record<Status, number>;
  fails: string[];
  checks: CheckResult[];
}

export function record(results: CheckResult[], now: number, host: string): RunRecord {
  const counts: Record<Status, number> = { PASS: 0, WAIT: 0, WARN: 0, FAIL: 0 };
  for (const r of results) counts[r.status]++;
  const fails = results.filter((r) => r.status === "FAIL").map((r) => r.id);
  return { ts: isoTs(now), host, ok: fails.length === 0, counts, fails, checks: results };
}

export function summary(rec: RunRecord): string {
  const head = `embr daily check ${rec.ts}: ${rec.ok ? "OK" : `${rec.fails.length} FAIL`} (${rec.counts.PASS} pass, ${rec.counts.WAIT} wait, ${rec.counts.WARN} warn, ${rec.counts.FAIL} fail)`;
  return [head, ...rec.checks.map((c) => `  ${c.status.padEnd(4)} ${c.id.padEnd(18)} ${c.text}`)].join("\n");
}

/** Alert lines for the JSONL sink: open for every FAIL, resolve for a check that failed last run and passes now. */
export function alertLines(rec: RunRecord, prevFails: string[]): { kind: "open" | "resolve"; id: string; text: string }[] {
  const out: { kind: "open" | "resolve"; id: string; text: string }[] = [];
  for (const c of rec.checks) if (c.status === "FAIL") out.push({ kind: "open", id: alertId(c.id), text: `DAILY ${c.id}: ${c.text}` });
  const now = new Set(rec.fails);
  // a whole group that threw is recorded under its group id ("demo"); it counts as checked again
  // once any check of that group ("demo:fresh") reports this run.
  const ranAgain = (id: string) => rec.checks.some((c) => c.id === id || c.id.startsWith(`${id}:`));
  for (const id of prevFails) if (!now.has(id) && ranAgain(id)) out.push({ kind: "resolve", id: alertId(id), text: `DAILY ${id}: resolved` });
  return out;
}

/** The FAIL ids of the last run in daily.jsonl text ([] when empty or unreadable). */
export function lastFails(jsonl: string): string[] {
  const lines = jsonl.trimEnd().split("\n").filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const r = JSON.parse(lines[i]!) as { fails?: string[] };
      return Array.isArray(r.fails) ? r.fails : [];
    } catch {
      // skip a torn line
    }
  }
  return [];
}
