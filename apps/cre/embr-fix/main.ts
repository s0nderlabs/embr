// embr daily fix workflow (production path, docs/CRE.md section 4.4).
//
// Cron -> for each GPU: fetch the published evidence file (files.embr.s0nderlabs.com) and, when it
// exists, the previous day's file -> recompute every cloud's day value, FRESH/HELD/OUT, the values,
// held_mask, median, status and action with the method code itself (verify.ts, formula from
// packages/sources) -> sha256 of the exact bytes is the evidence_hash -> one live spot check (Verda,
// under the 250 KB response cap) against the file's last reading, logged -> Borsh FixReport
// {gpu_id, day, values, held_mask, evidence_hash} -> CRE report -> Solana forwarder -> embr
// `on_report`. A GPU whose day did not price (action CARRY) is not written: the standby keeper
// carries it. Any verification failure or write that does not land fails the run (non-zero exit).
//
// Every address lives in config (scripts/make-config.ts writes it from ops/addresses.devnet.json).
import {
  ConsensusAggregationByFields,
  CronCapability,
  type CronPayload,
  handler,
  HTTPClient,
  type HTTPSendRequester,
  identical,
  median,
  Runner,
  type Runtime,
  SolanaClient,
  solanaAccountMeta,
} from "@chainlink/cre-sdk";
import { getBase58Decoder } from "@solana/codecs-strings";
import { verda } from "../../../packages/sources/src/parsers/verda";
import type { GpuId } from "../../../packages/sources/src/types";
import { Embr } from "./contracts/solana/ts/generated/Embr";
import { dayId, dayString, gpuIdBytes, hexToNums, lastReading, statusLine, verifyEvidence, writeFailure } from "./verify";

export type Target = {
  gpu: GpuId; // evidence GPU (panel): H100 | H200 | B200
  onchainId: string; // GpuIndex gpu_id (ASCII, <= 8): "H100", or "dH100" for the demo clock
  gpuIndex: string; // GpuIndex account address
  day?: number; // fixed on-chain day id (demo clock / proof runs); default = today + dayOffset
  evidenceDate?: string; // evidence file date when it differs from the on-chain day (demo clock)
};

export type Config = {
  schedule: string;
  chainSelector: string; // solana-devnet "16423721717087811551" (string: no JSON precision loss)
  programId: string; // embr
  forwarderState: string;
  forwarderAuthority: string; // PDA ["forwarder", forwarderState, programId] under the forwarder program
  configPda: string; // embr Config ["config"]
  filesBase: string; // https://files.embr.s0nderlabs.com
  methodHash: string; // the index method hash; the evidence must carry it
  dayOffset: number; // -1 = yesterday (the last finished UTC day)
  checkPrev: boolean; // fetch the previous day's file to prove HELD values
  spotCheck: { url: string; maxBytes: number } | null; // Verda instance-types page
  computeLimit: number;
  targets: Target[];
};

const INSTRUCTIONS_SYSVAR = "Sysvar1nstructions1111111111111111111111111";

/** One GPU's verification result, flattened so every DON node must agree on every field. */
type Checked = {
  ok: number; // 1 verified, 0 not
  err: string;
  action: string;
  values: string; // comma-separated micro-dollars
  heldMask: number;
  evidenceHash: string;
  median: number; // -1 when none
  status: string;
  holds: string;
  seeded: number;
  lastVerda: number; // latest OK Verda reading in the file for this GPU, -1 when none
};

const fetchText = (req: HTTPSendRequester, url: string): { status: number; text: string; header: string } => {
  const res = req.sendRequest({ url, method: "GET" }).result();
  const header = (res.headers as Record<string, string> | undefined)?.["x-embr-sha256"] ?? "";
  return { status: res.statusCode, text: new TextDecoder().decode(res.body), header };
};

const evidenceUrl = (cfg: Config, date: string, gpu: string) => `${cfg.filesBase}/evidence/${date}/${gpu}.json`;

const checkTarget = (req: HTTPSendRequester, cfg: Config, t: Target, date: string): Checked => {
  const fail = (err: string): Checked => ({ ok: 0, err, action: "", values: "", heldMask: 0, evidenceHash: "", median: -1, status: "", holds: "", seeded: 0, lastVerda: -1 });
  try {
    const cur = fetchText(req, evidenceUrl(cfg, date, t.gpu));
    if (cur.status !== 200) return fail(`evidence ${date}/${t.gpu}: http ${cur.status}`);
    let prev: string | null = null;
    if (cfg.checkPrev) {
      const p = fetchText(req, evidenceUrl(cfg, dayString(Date.parse(`${date}T00:00:00Z`) / 86_400_000 - 1), t.gpu));
      // only a 404 means "no previous file"; any other failure must not downgrade the HELD check
      if (p.status === 200) prev = p.text;
      else if (p.status !== 404) return fail(`previous evidence ${t.gpu}: http ${p.status}`);
    }
    const v = verifyEvidence(cur.text, { gpu: t.gpu, day: date, methodHash: cfg.methodHash }, prev);
    // the Worker stores the sha256 it computed at PUT time: the served bytes must match it
    if (cur.header && cur.header !== v.evidence_hash) return fail(`served bytes ${v.evidence_hash.slice(0, 12)} != stored sha256 ${cur.header.slice(0, 12)}`);
    const lv = lastReading(v.file, "verda");
    return {
      ok: 1,
      err: "",
      action: v.action,
      values: v.values.join(","),
      heldMask: v.held_mask,
      evidenceHash: v.evidence_hash,
      median: v.median_u ?? -1,
      status: v.status,
      holds: v.holds,
      seeded: v.seeded ? 1 : 0,
      lastVerda: lv ? lv.value_u : -1,
    };
  } catch (e) {
    return fail(String((e as Error)?.message ?? e).slice(0, 300));
  }
};

type Live = { H100: number; H200: number; B200: number; bytes: number };

// The spot check is logged, never enforced: every failure (timeout, DNS/TLS, response over the
// capability cap, parse error) becomes "no live value" (-1) instead of aborting the run.
const spot = (req: HTTPSendRequester, cfg: Config): Live => {
  const none = { H100: -1, H200: -1, B200: -1, bytes: 0 };
  if (!cfg.spotCheck) return none;
  try {
    const r = req.sendRequest({ url: cfg.spotCheck.url, method: "GET" }).result();
    if (r.statusCode !== 200 || r.body.length > cfg.spotCheck.maxBytes) return { ...none, bytes: r.body.length };
    const p = verda.parse(new TextDecoder().decode(r.body));
    const val = (g: GpuId) => (p[g].state === "OK" ? p[g].value_u : -1);
    return { H100: val("H100"), H200: val("H200"), B200: val("B200"), bytes: r.body.length };
  } catch {
    return none;
  }
};

const CHECKED_AGG = ConsensusAggregationByFields<Checked>({
  ok: identical,
  err: identical,
  action: identical,
  values: identical,
  heldMask: identical,
  evidenceHash: identical,
  median: identical,
  status: identical,
  holds: identical,
  seeded: identical,
  lastVerda: identical,
});

export const onCron = (runtime: Runtime<Config>, _p: CronPayload): string => {
  const cfg = runtime.config;
  const http = new HTTPClient();
  const now = runtime.now().getTime();

  let live: Live | null = null;
  if (cfg.spotCheck) {
    try {
      live = http.sendRequest(runtime, spot, ConsensusAggregationByFields<Live>({ H100: median, H200: median, B200: median, bytes: median }))(cfg).result();
      runtime.log(`spot check page ${live.bytes} bytes: verda H100=${live.H100} H200=${live.H200} B200=${live.B200}`);
    } catch (e) {
      runtime.log(`spot check unavailable (not enforced): ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    }
  }

  const rx = new Embr(new SolanaClient(BigInt(cfg.chainSelector)), cfg.programId);
  const failures: string[] = [];
  const done: string[] = [];

  for (const t of cfg.targets) {
    const day = t.day ?? dayId(now, cfg.dayOffset);
    const date = t.evidenceDate ?? dayString(day);
    const c = http.sendRequest(runtime, checkTarget, CHECKED_AGG)(cfg, t, date).result();
    if (!c.ok) {
      runtime.log(`${t.onchainId} day ${day}: REFUSED ${c.err}`);
      failures.push(`${t.onchainId}: ${c.err}`);
      continue;
    }
    runtime.log(
      `${t.onchainId} day ${day} (${date} ${t.gpu}): recomputed MATCH, status=${c.status} action=${c.action} median=${c.median} values=[${c.values}] held_mask=${c.heldMask} holds=${c.holds} seeded=${c.seeded} evidence=${c.evidenceHash}`,
    );
    if (live) {
      const lv = live[t.gpu];
      runtime.log(`${t.onchainId} spot check verda: live=${lv} file_last=${c.lastVerda} ${lv === c.lastVerda ? "MATCH" : "DIFFERS (Verda reprices daily; logged, not enforced)"}`);
    }
    if (c.action !== "POST") {
      runtime.log(`${t.onchainId} day ${day}: day did not price (CARRY); left to the standby keeper`);
      continue;
    }

    const remaining = [
      solanaAccountMeta(cfg.forwarderState, false),
      solanaAccountMeta(cfg.forwarderAuthority, false),
      solanaAccountMeta(cfg.configPda, false),
      solanaAccountMeta(t.gpuIndex, true),
      solanaAccountMeta(INSTRUCTIONS_SYSVAR, false),
    ];
    const res = rx.writeReportFromFixReport(
      runtime,
      {
        gpuId: gpuIdBytes(t.onchainId),
        day,
        values: c.values.split(",").map(Number),
        heldMask: c.heldMask,
        evidenceHash: hexToNums(c.evidenceHash),
      },
      remaining,
      { computeLimit: cfg.computeLimit },
    );
    runtime.log(`${t.onchainId} ${statusLine(res)}`);
    if (res.txSignature && res.txSignature.length > 0) {
      const sig = getBase58Decoder().decode(res.txSignature);
      runtime.log(`${t.onchainId} txHash=${sig}`);
      runtime.log(`${t.onchainId} explorer=https://explorer.solana.com/tx/${sig}?cluster=devnet`);
    }
    const failed = writeFailure(res);
    if (failed) failures.push(`${t.onchainId} day ${day}: ${failed}`);
    else done.push(`${t.onchainId}:${day}`);
  }

  if (failures.length > 0) throw new Error(`fix run failed: ${failures.join(" | ")}`);
  return `posted ${done.join(" ")}`;
};

export const initWorkflow = (config: Config) => {
  // parse early so a bad config fails at load, not at 00:45
  for (const t of config.targets) gpuIdBytes(t.onchainId);
  const cron = new CronCapability();
  return [handler(cron.trigger({ schedule: config.schedule }), onCron)];
};

export async function main() {
  const runner = await Runner.newRunner<Config>();
  await runner.run(initWorkflow);
}
