#!/usr/bin/env bun
// embr daily check for judging week (Dec 9 to 15 2026). Run by launchd at 01:30 and 13:30 UTC
// (xyz.s0nderlabs.embr-daily) and on demand. Reads only: it sends no transaction and prints no key.
//
//   1. fix:<GPU>        yesterday's (UTC) fix of H100, H200, B200 is on chain (CRE or standby), its
//                       published evidence file hashes to the on-chain evidence hash, and recomputing
//                       the day from the file's readings gives the on-chain value (RECOMPUTE MATCH)
//   2. demo:fresh       dH100 got a fix in the last 30 min
//      demo:month       the live demo month has a series with both Phoenix markets set and active
//      demo:roll        every earlier demo month is final, tombstoned and settled once due
//   3. program:hash     devnet embr = the newest verified build (ops/verify/check-deployed.sh)
//      resolve:deployed embr-resolve is deployed
//   4. sol:<key>        admin, keeper, faucet-op, poster-standby, agent-gas above their minimums
//      api:health, api:config, mcp:auth (401 without a token)
//
// Output: a summary on stdout, one JSON line appended to EMBR_DAILY_LOG (default
// ~/.local/state/embr/daily.jsonl), and for each FAIL an {"kind":"open","id":"DAILY_<check>"} line
// in the alert JSONL (ops/alerts/alertlog.ts; a check that passes again gets a "resolve" line).
// No Telegram here: the alert checker owns Telegram. Exit 1 on any FAIL.
//
//   bun ops/daily/check.ts           run, log, alert
//   bun ops/daily/check.ts --dry     run and print only (no daily.jsonl line, no alert lines)
//   bun ops/daily/check.ts --json    also print the JSON record
//
// RPC: EMBR_RPC_URL, else Helius devnet from the Keychain, else public devnet (always devnet,
// never the solana CLI's global config). The URL is never printed.
import { decodeTokenAccount, TOKEN_ACCOUNT_SIZE } from "../../apps/keeper/src/spl";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { balance, getAccount, getAccounts } from "../../apps/keeper/src/chain";
import { today as demoToday, monthLabel } from "../../apps/keeper/src/demo";
import { fetchGpuAt, seriesOf, syncedState, type GpuIndex } from "../../apps/keeper/src/embr";
import { rpcUrl } from "../../apps/keeper/src/env";
import { dayStart, firstDayOf, monthOf } from "../../packages/client/src/math";
import { base58Encode, decodeMarketHeader, getAssociatedTokenAddress, MARKET_HEADER_SIZE } from "../../packages/phoenix/src/index";
import type { GpuId } from "../../packages/sources/src/types";
import { alertLogPath, appendAlert } from "../alerts/alertlog";
import {
  alertLines,
  evalApiConfig,
  evalApiHealth,
  evalDemoFresh,
  evalDemoMonth,
  evalDemoRoll,
  evalFixStage,
  evalMcp,
  evalPostedFix,
  evalProgramHash,
  evalResolveDeployed,
  evalSol,
  failedWith,
  fixStage,
  isoDay,
  lastFails,
  newestVerifiedHash,
  record,
  summary,
  toHex,
  type CheckResult,
  type Fetched,
  type SeriesView,
  type SlotView,
} from "./logic";

const HERE = import.meta.dir;
const REPO = resolve(HERE, "..", "..");
const cfg = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8")) as {
  realGpus: GpuId[];
  demoGpu: string;
  filesBase: string;
  apiBase: string;
  mcpUrl: string;
  fixLateAfterUtcMin: number;
  creMissedAfterUtcMin: number;
  demoStaleSecs: number;
  rollDueSecs: number;
  resolveProgram: string;
  minSol: Record<string, number>;
  keyFiles: Record<string, string>;
};
const addrs = JSON.parse(readFileSync(process.env.EMBR_ADDRESSES ?? join(REPO, "ops", "addresses.devnet.json"), "utf8")) as {
  program: string;
  keys: Record<string, string>;
  gpus: Record<string, { address: string; firstDay: number }>;
  tusd: { mint: string };
};
const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry");
const host = process.env.EMBR_ALERT_HOST ?? "mac";
const dailyLog = process.env.EMBR_DAILY_LOG ?? join(homedir(), ".local/state/embr/daily.jsonl");
const verifyDir = process.env.EMBR_VERIFY_DIR ?? join(homedir(), ".cache/embr/verify");
const now = Math.floor(Date.now() / 1000);

async function get(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Fetched & { json?: unknown }> {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await r.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: r.status, text, header: r.headers.get("x-embr-sha256"), json };
  } catch (e) {
    return { status: 0, error: String((e as Error).message).slice(0, 120) };
  }
}

const slotOf = (gi: GpuIndex, day: number): SlotView | null => {
  const f = gi.ring[day % 96];
  if (!f || f.day !== day) return null;
  return { day: f.day, value: f.value, status: f.status, flags: f.flags, n: f.n, fresh: f.fresh, postedTs: Number(f.postedTs), evidenceHash: toHex(f.evidenceHash) };
};

// ------------------------------------------------------------------ 1
async function checkRealFix(gpu: GpuId): Promise<CheckResult> {
  const gi = await fetchGpuAt(addrs.gpus[gpu]!.address);
  if (!gi) return { id: `fix:${gpu}`, status: "FAIL", text: `${gpu}: GpuIndex account not found` };
  const st = fixStage(now, { firstDay: gi.firstDay, nextDay: gi.nextDay }, cfg.fixLateAfterUtcMin, cfg.creMissedAfterUtcMin);
  const early = evalFixStage(gpu, st, gi.firstDay);
  if (early) return early;
  const slot = slotOf(gi, st.day);
  if (!slot) return { id: `fix:${gpu}`, status: "FAIL", text: `${gpu}: next_day says ${isoDay(st.day)} is posted but its ring slot holds another day` };
  const ev = await get(`${cfg.filesBase}/evidence/${isoDay(st.day)}/${gpu}.json`);
  // the previous day proves HELD values; on the first day it is usually a 404 (= no previous file)
  const prev = await get(`${cfg.filesBase}/evidence/${isoDay(st.day - 1)}/${gpu}.json`);
  return evalPostedFix({ gpu, slot, methodHash: toHex(gi.methodHash), ev, prev });
}

// ------------------------------------------------------------------ 2
async function checkDemo(): Promise<CheckResult[]> {
  const gpuAddr = addrs.gpus[cfg.demoGpu]!.address;
  const gi = await fetchGpuAt(gpuAddr);
  if (!gi) return [{ id: "demo:fresh", status: "FAIL", text: `${cfg.demoGpu}: GpuIndex account not found` }];
  const out: CheckResult[] = [evalDemoFresh(cfg.demoGpu, gi.ring.map((f) => Number(f.postedTs)), now, cfg.demoStaleSecs)];
  const t = demoToday(gi, now);
  if (t === null) return [...out, { id: "demo:month", status: "WAIT", text: `${cfg.demoGpu}: demo clock not live yet` }];
  const clock = { epochTs: gi.epochTs, epochDay: gi.epochDay, daySecs: gi.daySecs };
  const cur = monthOf(t);
  const list = await seriesOf(gpuAddr);
  const keeper = addrs.keys.keeper!;
  const extra = list.flatMap((s) => [s.data.longMarket, s.data.shortMarket, getAssociatedTokenAddress(keeper, s.data.longMint), getAssociatedTokenAddress(keeper, s.data.shortMint)]);
  const accts = await getAccounts(extra);
  const statusOf = (a: { data: Uint8Array } | null) => (!a || a.data.length < MARKET_HEADER_SIZE ? null : decodeMarketHeader(a.data).status as number);
  const tokens = (a: { data: Uint8Array } | null) => (!a || a.data.length < TOKEN_ACCOUNT_SIZE ? 0n : decodeTokenAccount(a.data).amount);
  const views: SeriesView[] = list.map((s, i) => {
    const d = s.data;
    const [lm, sm, la, sa] = accts.slice(4 * i, 4 * i + 4);
    return {
      address: s.address,
      month: d.month,
      label: monthLabel(d.month),
      longMarket: d.longMarket,
      shortMarket: d.shortMarket,
      k: d.k,
      syncedK: syncedState(d, gi, now).k,
      n: d.n,
      longStatus: statusOf(lm ?? null),
      shortStatus: statusOf(sm ?? null),
      keeperLong: tokens(la ?? null),
      keeperShort: tokens(sa ?? null),
      endTs: dayStart(clock, firstDayOf(d.month + 1)),
    };
  });
  out.push(evalDemoMonth(cfg.demoGpu, cur, monthLabel(cur), views));
  out.push(evalDemoRoll(cfg.demoGpu, cur, views, now, cfg.rollDueSecs));
  return out;
}

// ------------------------------------------------------------------ 3
function checkProgramHash(): CheckResult {
  const expected = newestVerifiedHash(verifyDir);
  if (!expected) return evalProgramHash(null, { code: 1, out: "" });
  // check-deployed.sh dumps with an explicit devnet RPC (-u) and never prints it
  const solanaBin = join(homedir(), ".local/share/solana/install/active_release/bin");
  const r = Bun.spawnSync(["/bin/bash", join(REPO, "ops/verify/check-deployed.sh"), expected.hash], {
    env: { ...process.env, PATH: `${solanaBin}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin` },
    stdout: "pipe",
    stderr: "pipe",
    timeout: 180_000,
  });
  const out = (r.stdout.toString() + r.stderr.toString()).replace(/api-key=[^&\s"')]+/gi, "api-key=<hidden>");
  return evalProgramHash(expected, { code: r.exitCode ?? 1, out });
}

async function checkResolve(): Promise<CheckResult> {
  const p = await getAccount(cfg.resolveProgram);
  if (!p) return evalResolveDeployed(cfg.resolveProgram, null, null);
  const pd = p.data.length >= 36 && p.data[0] === 2 ? base58Encode(p.data.slice(4, 36)) : null;
  const d = pd ? await getAccount(pd) : null;
  return evalResolveDeployed(cfg.resolveProgram, { owner: p.owner, programData: pd }, d ? { bytes: d.data.length } : null);
}

// ------------------------------------------------------------------ 4
/** Public key of a key file (the last 32 bytes of a Solana keypair). The secret is never printed. */
function pubkeyOfFile(path: string): string | null {
  try {
    const kp = JSON.parse(readFileSync(path, "utf8")) as number[];
    const pk = base58Encode(Uint8Array.from(kp.slice(32, 64)));
    kp.fill(0);
    return pk;
  } catch {
    return null;
  }
}

async function checkSol(): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const [name, min] of Object.entries(cfg.minSol)) {
    const file = cfg.keyFiles[name];
    const pk = addrs.keys[name] ?? (file ? pubkeyOfFile(file.replace(/^~/, homedir())) : null);
    if (!pk) {
      out.push({ id: `sol:${name}`, status: "FAIL", text: `${name}: no public key (not in the address book, key file unreadable)` });
      continue;
    }
    try {
      out.push(evalSol(name, pk, Number(await balance(pk)) / 1e9, min));
    } catch (e) {
      out.push(failedWith(`sol:${name}`, e));
    }
  }
  return out;
}

async function checkApi(): Promise<CheckResult[]> {
  const [h, c, m] = await Promise.all([
    get(`${cfg.apiBase}/health`),
    get(`${cfg.apiBase}/v1/config`),
    get(cfg.mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
  ]);
  return [
    evalApiHealth({ status: h.status, json: h.json, error: h.error }),
    evalApiConfig({ status: c.status, json: c.json, error: c.error }, { programId: addrs.program, usdMint: addrs.tusd.mint }),
    evalMcp(cfg.mcpUrl, { status: m.status, error: m.error }),
  ];
}

// ------------------------------------------------------------------ main
async function safe(id: string, f: () => Promise<CheckResult | CheckResult[]> | CheckResult): Promise<CheckResult[]> {
  try {
    const r = await f();
    return Array.isArray(r) ? r : [r];
  } catch (e) {
    return [failedWith(id, e)];
  }
}

const url = rpcUrl();
if (!/devnet/.test(url)) throw new Error("refusing to run: the RPC is not a devnet endpoint");

const groups = await Promise.all([
  ...cfg.realGpus.map((g) => safe(`fix:${g}`, () => checkRealFix(g))),
  safe("demo", checkDemo),
  safe("program:hash", checkProgramHash),
  safe("resolve:deployed", checkResolve),
  safe("sol", checkSol),
  safe("api", checkApi),
]);
const rec = record(groups.flat(), now, host);
console.log(summary(rec));
if (args.has("--json")) console.log(JSON.stringify(rec));

if (!DRY) {
  const prev = existsSync(dailyLog) ? lastFails(readFileSync(dailyLog, "utf8")) : [];
  mkdirSync(dirname(dailyLog), { recursive: true });
  appendFileSync(dailyLog, `${JSON.stringify(rec)}\n`);
  const lines = alertLines(rec, prev);
  const sink = alertLogPath();
  for (const l of lines) appendAlert({ ...l, host }, sink);
  console.log(`logged to ${dailyLog}${lines.length ? `; ${lines.length} alert line(s) to ${sink}` : ""}`);
}
process.exit(rec.ok ? 0 : 1);
