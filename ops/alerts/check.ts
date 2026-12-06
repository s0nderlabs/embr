#!/usr/bin/env bun
// embr alert checker. Runs every 10 minutes: on the box as the PRIMARY (systemd timer
// embr-alerts.timer) and on the Mac as the STANDBY (launchd xyz.s0nderlabs.embr-alerts). The standby
// stays quiet while the box checker's heartbeat is fresh; when it goes stale (box down, timer dead)
// the Mac runs every check itself and opens CHECKER_DOWN.
//
// Incidents (one Telegram message when one opens, one when it resolves; state in EMBR_ALERT_STATE).
// Every open/resolve is first appended to the local JSONL log (EMBR_ALERT_LOG, see alertlog.ts),
// then sent; a Telegram failure never loses state: the message waits in state.outbox and is
// retried on the next run (the JSONL line is written once).
//   FIX_LATE:<gpu>:<day>  no fix for a real GPU's day D by 02:00 UTC on D+1 (D >= first day)
//   READER_STALE          the reader's last hourly pass is older than 2 h
//   KEEPER_STALE          the demo index (dH100) has no fix posted in the last 30 min
//   LOW_SOL:<key>         keeper < 0.15, faucet-op < 0.1, cre-sim < 0.03, poster-standby < 0.02 SOL
//   API_DOWN              https://api.embr.s0nderlabs.com/health not ok on 2 runs in a row
//   CHECKER_DOWN          (standby only) the box checker has not run for 25 min
// A check that cannot run (RPC error, ssh unreachable) neither opens nor resolves its incidents.
//
//   bun ops/alerts/check.ts            run once (role from EMBR_ALERT_ROLE: primary | standby)
//   bun ops/alerts/check.ts --dry      evaluate and print, send nothing, keep the state untouched
//   bun ops/alerts/check.ts --test     send one test message and exit
//   bun ops/alerts/check.ts --log-test append one {"kind":"test"} line to the JSONL log, no Telegram
//
// Env: EMBR_ALERT_ROLE, EMBR_ALERT_LOG, EMBR_ALERT_STATE (default /var/lib/embr/alerts/state.json on Linux,
// ~/.config/embr/alerts/state.json on the Mac), EMBR_RPC_URL (else Keychain Helius, else public),
// EMBR_READER_HEARTBEAT (default /var/lib/embr/readings/heartbeat.json), EMBR_ADDRESSES,
// EMBR_TELEGRAM_TOKEN / EMBR_TELEGRAM_CHAT (else Keychain), EMBR_SSH_KEY (standby, default
// ~/.config/embr/keys/embr-box.pem).

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gpuIndexAddress, makeRpc, readIndex, type Rpc } from "../../apps/reader/src/chain";
import { redactUrl, rpcUrl } from "../../apps/reader/src/config";
import { alertLogPath, appendAlert } from "./alertlog";
import { sendTelegram, telegramCreds } from "./notify";

const HERE = import.meta.dir;
const REPO = resolve(HERE, "..", "..");
const cfg = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8")) as {
  apiHealth: string;
  box: string;
  realGpus: string[];
  demoGpu: string;
  fixLateAfterUtcMin: number;
  readerStaleSecs: number;
  keeperStaleSecs: number;
  primaryStaleSecs: number;
  apiDownConfirmRuns: number;
  minSol: Record<string, number>;
};
const addrs = JSON.parse(readFileSync(process.env.EMBR_ADDRESSES ?? join(REPO, "ops", "addresses.devnet.json"), "utf8")) as {
  keys: Record<string, string>;
  gpus: Record<string, { address: string; firstDay: number; demo: boolean }>;
};

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry");
const role = (process.env.EMBR_ALERT_ROLE ?? (process.platform === "darwin" ? "standby" : "primary")) as "primary" | "standby";
const host = process.env.EMBR_ALERT_HOST ?? (role === "primary" ? "box" : "mac");
const statePath =
  process.env.EMBR_ALERT_STATE ?? (process.platform === "darwin" ? join(homedir(), ".config/embr/alerts/state.json") : "/var/lib/embr/alerts/state.json");
const now = Math.floor(Date.now() / 1000);
const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000Z", "Z");
const dayStr = (id: number) => new Date(id * 86_400_000).toISOString().slice(0, 10);
const log = (m: string) => console.log(`${new Date().toISOString()} [alerts ${host}] ${m}`);

interface Incident {
  key: string;
  since: number;
  text: string;
}
interface State {
  open: Record<string, Incident>;
  /** consecutive runs a not-yet-open problem was seen */
  pending: Record<string, number>;
  lastRun: number;
  role: string;
  /** Telegram messages that failed to send, retried next run (oldest first, capped) */
  outbox: string[];
}
const OUTBOX_MAX = 20;

function loadState(): State {
  try {
    const s = JSON.parse(readFileSync(statePath, "utf8")) as State;
    return { open: s.open ?? {}, pending: s.pending ?? {}, lastRun: s.lastRun ?? 0, role, outbox: s.outbox ?? [] };
  } catch {
    return { open: {}, pending: {}, lastRun: 0, role, outbox: [] };
  }
}
function saveState(s: State) {
  mkdirSync(dirname(statePath), { recursive: true });
  const tmp = `${statePath}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(s, null, 1));
  renameSync(tmp, statePath);
}

interface Problem {
  key: string;
  text: string;
}
/** group -> problems found (empty = checked and fine); a group missing here could not be checked */
type Findings = Map<string, Problem[]>;

const sshOnce = (cmd: string, timeoutMs: number): string | null => {
  const key = process.env.EMBR_SSH_KEY ?? join(homedir(), ".config/embr/keys/embr-box.pem");
  const r = Bun.spawnSync(["ssh", "-i", key, "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", cfg.box, cmd], {
    stderr: "ignore",
    timeout: timeoutMs,
  });
  return r.exitCode === 0 ? r.stdout.toString() : null;
};
let ipRefreshed = false;
/** ssh to the box; on failure (the Mac's rotating public IP fell out of the box security group)
 *  run ops/standby/allow-my-ip.sh once per run and retry, so an IP change is not a CHECKER_DOWN. */
const ssh = (cmd: string, timeoutMs = 20_000): string | null => {
  const out = sshOnce(cmd, timeoutMs);
  // --dry never changes infrastructure, so it skips the security-group refresh
  if (out !== null || ipRefreshed || role !== "standby" || DRY) return out;
  ipRefreshed = true;
  const fix = Bun.spawnSync(["bash", join(REPO, "ops/standby/allow-my-ip.sh")], { stderr: "pipe", timeout: 90_000 });
  log(`ssh failed; ${(fix.stdout.toString() || fix.stderr.toString()).trim().slice(0, 160)}`);
  // retry whatever the helper's exit code: it may have added the rule before failing or timing out
  return sshOnce(cmd, timeoutMs);
};

async function checkChain(rpc: Rpc, f: Findings) {
  // FIX_LATE: real GPUs
  const today = Math.floor(now / 86_400);
  const minuteOfDay = Math.floor((now % 86_400) / 60);
  const late: Problem[] = [];
  let ok = true;
  for (const g of cfg.realGpus) {
    try {
      const st = await readIndex(rpc, await gpuIndexAddress(g, addrs.gpus[g]?.address));
      if (!st) {
        late.push({ key: `FIX_LATE:${g}:none`, text: `${g}: GpuIndex account not found` });
        continue;
      }
      // the fix for D = today-1 is due by 02:00 UTC today; any earlier missing day is late too
      const due = minuteOfDay >= cfg.fixLateAfterUtcMin ? today - 1 : today - 2;
      if (due >= st.firstDay && st.nextDay <= due) {
        late.push({
          key: `FIX_LATE:${g}:${dayStr(st.nextDay)}`,
          text: `FIX_LATE ${g}: no fix for ${dayStr(st.nextDay)} on-chain (next_day ${st.nextDay}); due by 02:00 UTC on ${dayStr(st.nextDay + 1)}. CRE (00:45) and the standby poster (01:30) both missed it.`,
        });
      }
    } catch (e) {
      ok = false;
      log(`FIX_LATE ${g}: check failed ${String((e as Error).message).slice(0, 160)}`);
    }
  }
  if (ok) f.set("FIX_LATE", late);

  // KEEPER_STALE: demo index
  try {
    const d = addrs.gpus[cfg.demoGpu];
    const st = await readIndex(rpc, await gpuIndexAddress(cfg.demoGpu, d?.address));
    if (st) {
      const ring = st.raw.ring;
      let last = 0;
      for (const s of ring) if (Number(s.postedTs) > last) last = Number(s.postedTs);
      const age = now - last;
      f.set(
        "KEEPER_STALE",
        age > cfg.keeperStaleSecs
          ? [{ key: "KEEPER_STALE", text: `KEEPER_STALE: the demo index ${cfg.demoGpu} last got a fix ${Math.round(age / 60)} min ago (${last ? iso(last) : "never"}); the keeper's demo clock is not posting.` }]
          : [],
      );
    }
  } catch (e) {
    log(`KEEPER_STALE: check failed ${String((e as Error).message).slice(0, 160)}`);
  }

  // LOW_SOL
  const low: Problem[] = [];
  let solOk = true;
  for (const [name, min] of Object.entries(cfg.minSol)) {
    const pk = addrs.keys[name];
    if (!pk) continue;
    try {
      const lamports = Number((await rpc.getBalance(pk as never, { commitment: "confirmed" }).send()).value);
      const sol = lamports / 1e9;
      if (sol < min) low.push({ key: `LOW_SOL:${name}`, text: `LOW_SOL ${name} ${pk}: ${sol.toFixed(4)} SOL, below ${min} SOL. Top it up on devnet.` });
    } catch (e) {
      solOk = false;
      log(`LOW_SOL ${name}: check failed ${String((e as Error).message).slice(0, 160)}`);
    }
  }
  if (solOk) f.set("LOW_SOL", low);
}

function readerHeartbeat(): { at: number } | null | "unknown" {
  if (role === "primary" || process.env.EMBR_READER_HEARTBEAT) {
    const p = process.env.EMBR_READER_HEARTBEAT ?? "/var/lib/embr/readings/heartbeat.json";
    if (!existsSync(p)) return null;
    try {
      return { at: (JSON.parse(readFileSync(p, "utf8")) as { last_hourly_at: number }).last_hourly_at };
    } catch {
      return "unknown";
    }
  }
  const out = ssh("sudo cat /var/lib/embr/readings/heartbeat.json 2>/dev/null || echo '{}'");
  if (out === null) return "unknown";
  try {
    const j = JSON.parse(out) as { last_hourly_at?: number };
    return j.last_hourly_at ? { at: j.last_hourly_at } : null;
  } catch {
    return "unknown";
  }
}

function checkReader(f: Findings) {
  const hb = readerHeartbeat();
  if (hb === "unknown") return log("READER_STALE: heartbeat unreadable, skipped");
  const at = hb?.at ?? 0;
  const age = now - at;
  f.set(
    "READER_STALE",
    age > cfg.readerStaleSecs
      ? [{ key: "READER_STALE", text: `READER_STALE: the reader's last hourly read was ${at ? `${Math.round(age / 60)} min ago (${iso(at)})` : "never"}. A day needs 12 OK hours per cloud.` }]
      : [],
  );
}

async function checkApi(f: Findings) {
  let why = "";
  try {
    const r = await fetch(cfg.apiHealth, { signal: AbortSignal.timeout(15_000) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean };
    if (!r.ok || j.ok !== true) why = `http ${r.status}, ok=${String(j.ok)}`;
  } catch (e) {
    why = String((e as Error).message).slice(0, 120);
  }
  f.set("API_DOWN", why ? [{ key: "API_DOWN", text: `API_DOWN: ${cfg.apiHealth} is not healthy (${why}).` }] : []);
}

function confirmRuns(key: string): number {
  return key === "API_DOWN" ? cfg.apiDownConfirmRuns : 1;
}

const logPath = alertLogPath();

/** Send one Telegram line; on failure queue it in the outbox. Never throws, so state is always saved. */
async function send(msg: string, state: State, sent: string[]): Promise<boolean> {
  try {
    await sendTelegram(msg);
    sent.push(msg);
    log(`sent: ${msg}`);
    return true;
  } catch (e) {
    log(`SEND FAILED (queued for the next run): ${String((e as Error).message)} :: ${msg}`);
    state.outbox = [...state.outbox, msg].slice(-OUTBOX_MAX);
    return false;
  }
}

/** One incident transition: JSONL line(s) first (one per id), then Telegram. */
async function announce(kind: "open" | "resolve", ids: string[], text: string, state: State, sent: string[]) {
  const msg = `[embr ${host}] ${text}`;
  if (DRY) {
    log(`(dry) would log ${kind} ${ids.join(",")} and send: ${msg}`);
    return;
  }
  for (const id of ids) appendAlert({ kind, id, text, host }, logPath);
  await send(msg, state, sent);
}

/** Retry the messages earlier runs could not deliver (their JSONL lines are already written). */
async function flushOutbox(state: State, sent: string[]) {
  if (DRY || state.outbox.length === 0) return;
  const queued = state.outbox;
  state.outbox = [];
  log(`retrying ${queued.length} queued message(s)`);
  for (const msg of queued) await send(msg, state, sent);
}

/** Returns false when a Telegram message is still undelivered (exit 1), after the state is saved. */
async function main(): Promise<boolean> {
  if (args.has("--test")) {
    const id = await sendTelegram(`[embr ${host}] test alert from ${hostname()} at ${iso(now)}: the alert path works.`);
    log(`test alert sent (message ${id})`);
    return true;
  }
  if (args.has("--log-test")) {
    const ok = appendAlert({ kind: "test", id: "TEST", text: `test line from ${hostname()} at ${iso(now)}: the JSONL alert log works.`, host }, logPath);
    log(ok ? `test line appended to ${logPath}` : `test line NOT appended to ${logPath}`);
    return ok;
  }
  const hasCreds = DRY || telegramCreds() !== null;
  if (!hasCreds) log("no Telegram creds: incidents still go to the JSONL log and wait in the outbox");
  const state = loadState();
  const sent: string[] = [];
  const f: Findings = new Map();
  await flushOutbox(state, sent);

  if (role === "standby") {
    const out = ssh("sudo cat /var/lib/embr/alerts/state.json 2>/dev/null || echo '{}'");
    let primaryLast = 0;
    try {
      primaryLast = out ? ((JSON.parse(out) as { lastRun?: number }).lastRun ?? 0) : 0;
    } catch {
      primaryLast = 0;
    }
    const primaryAge = now - primaryLast;
    if (primaryLast > 0 && primaryAge <= cfg.primaryStaleSecs) {
      log(`primary checker ran ${primaryAge}s ago: standing by`);
      const keys = Object.keys(state.open);
      if (keys.length > 0) {
        await announce("resolve", keys, `resolved (box checker is back and owns alerts again): ${keys.join(", ")}`, state, sent);
        state.open = {};
      }
      state.pending = {};
      state.lastRun = now;
      if (!DRY) saveState(state);
      return hasCreds && state.outbox.length === 0;
    }
    f.set("CHECKER_DOWN", [
      {
        key: "CHECKER_DOWN",
        text: `CHECKER_DOWN: the box alert checker last ran ${primaryLast ? `${Math.round(primaryAge / 60)} min ago` : "never (or the box is unreachable over ssh)"}. The Mac standby checker is covering. See ops/standby/README.md.`,
      },
    ]);
  }

  const url = rpcUrl();
  log(`role ${role}, rpc ${redactUrl(url)}, state ${statePath}`);
  const rpc = makeRpc(url);
  await checkChain(rpc, f);
  checkReader(f);
  await checkApi(f);

  // open / resolve
  const seen = new Set<string>();
  for (const [group, problems] of f) {
    for (const p of problems) {
      seen.add(p.key);
      if (state.open[p.key]) continue;
      const n = (state.pending[p.key] ?? 0) + 1;
      state.pending[p.key] = n;
      if (n >= confirmRuns(p.key)) {
        await announce("open", [p.key], `ALERT ${p.text}`, state, sent);
        state.open[p.key] = { key: p.key, since: now, text: p.text };
        delete state.pending[p.key];
      } else log(`${p.key}: seen ${n}/${confirmRuns(p.key)}`);
    }
    const prefix = group;
    for (const key of Object.keys(state.open)) {
      if ((key === prefix || key.startsWith(`${prefix}:`)) && !seen.has(key)) {
        const inc = state.open[key]!;
        await announce("resolve", [key], `resolved ${key} after ${Math.max(1, Math.round((now - inc.since) / 60))} min`, state, sent);
        delete state.open[key];
      }
    }
    for (const key of Object.keys(state.pending)) if ((key === prefix || key.startsWith(`${prefix}:`)) && !seen.has(key)) delete state.pending[key];
  }
  state.lastRun = now;
  if (!DRY) saveState(state);
  const checked = [...f.keys()].join(",");
  log(`checked ${checked}; open: ${Object.keys(state.open).join(", ") || "none"}; sent ${sent.length}; queued ${state.outbox.length}`);
  return hasCreds && state.outbox.length === 0;
}

try {
  process.exit((await main()) ? 0 : 1);
} catch (e) {
  log(`error: ${String((e as Error).message).slice(0, 300)}`);
  process.exit(1);
}
