// The daily job for day D (run at 00:30 UTC on D+1): per GPU compute the fix, publish its evidence,
// then act as the standby poster until the deadline. Each step is recorded in daily/<D>.json.

import { existsSync } from "node:fs";
import { dayIdOf, dayOfId, GPUS, type GpuId } from "@embr/sources";
import type { KeyPairSigner } from "@solana/kit";
import { carryFix, gpuIndexAddress, makeRpc, postFix, readIndex, loadSigner, type Rpc } from "./chain";
import { filesToken, loadAddresses, redactUrl, rpcUrl, type ReaderConfig } from "./config";
import { buildDay, carryAfterEvidence, postableFromEvidence, type Postable } from "./daily";
import { log, warn } from "./log";
import { getFile, evidencePath, publishEvidence } from "./publish";
import { decide } from "./standby";
import { standbyDeadline } from "./schedule";
import type { DailyRecord, GpuDaily, Store } from "./store";

export interface DailyOptions {
  publish: boolean;
  post: boolean;
  /** wait for the CRE post until the deadline (false = act now) */
  wait: boolean;
  seeded?: boolean;
  gpus?: readonly GpuId[];
  /** deadline override, unix seconds */
  deadline?: number;
  now?: () => number;
}

interface ChainCtx {
  rpc: Rpc;
  signer: KeyPairSigner;
  listed: Partial<Record<string, string>>;
}

async function chainCtx(cfg: ReaderConfig): Promise<ChainCtx | string> {
  if (!existsSync(cfg.posterKeyPath)) return `no poster key at ${cfg.posterKeyPath}`;
  const url = rpcUrl();
  log(`rpc ${redactUrl(url)}`);
  const signer = await loadSigner(cfg.posterKeyPath);
  const addrs = loadAddresses(cfg.addressesPath);
  return { rpc: makeRpc(url), signer, listed: addrs?.gpuIndex ?? {} };
}

/** Evidence text for a day: the published file wins, else the local one. */
async function evidenceFor(store: Store, cfg: ReaderConfig, day: string, gpu: GpuId): Promise<string | null> {
  const remote = await getFile(evidencePath(day, gpu), { base: cfg.filesBase }).catch(() => null);
  return remote ?? store.evidence(day, gpu);
}

/** Standby loop for one GPU. Returns what ended up on-chain for `day`. */
export async function standby(
  store: Store,
  cfg: ReaderConfig,
  ctx: ChainCtx,
  gpu: GpuId,
  target: Postable,
  opts: { wait: boolean; deadline: number; now: () => number },
): Promise<Pick<GpuDaily, "onchain" | "signature" | "note">> {
  const addr = await gpuIndexAddress(gpu, ctx.listed[gpu]);
  const notes: string[] = [];
  let signature: string | null = null;
  for (let guard = 0; guard < 64; guard++) {
    const st = await readIndex(ctx.rpc, addr);
    if (!st) return { onchain: "skipped", signature, note: `no GpuIndex account at ${addr}` };
    if (!st.posters.includes(ctx.signer.address)) return { onchain: "skipped", signature, note: `${ctx.signer.address} is not a poster of ${gpu}` };
    const slot = st.raw.ring[target.day_id % st.raw.ring.length] ?? null;
    const d = decide({
      day: target.day_id,
      nextDay: st.nextDay,
      hasFirst: st.hasFirst,
      firstDay: st.firstDay,
      now: opts.now(),
      deadline: opts.wait ? opts.deadline : 0,
      action: target.action,
      slot: slot ? { day: slot.day, status: slot.status, flags: slot.flags } : null,
    });
    switch (d.kind) {
      case "done":
        notes.push(`day ${target.day} on-chain (${d.by})`);
        return { onchain: signature ? "posted" : d.by === "cre" ? "cre" : d.by === "carried" ? "carried" : "already", signature, note: notes.join("; ") };
      case "not_started":
        return { onchain: "skipped", signature, note: `index starts at day ${dayOfId(d.firstDay)}` };
      case "wait":
        await new Promise((r) => setTimeout(r, Math.min(cfg.pollMs, Math.max(1000, (d.until - opts.now()) * 1000))));
        continue;
      case "fill": {
        const fd = dayOfId(d.day);
        const text = await evidenceFor(store, cfg, fd, gpu);
        const p = text ? postableFromEvidence(text) : null;
        try {
          if (p && p.action === "POST") {
            const sig = await postFix(ctx.rpc, ctx.signer, addr, p);
            notes.push(`filled ${fd} by post_fix ${sig}`);
          } else if (st.hasFirst) {
            const sig = await carryFix(ctx.rpc, ctx.signer, addr, d.day);
            notes.push(`filled ${fd} by carry_fix ${sig}`);
          } else {
            return { onchain: "failed", signature, note: `index missing ${fd} and has no first post to carry` };
          }
        } catch (e) {
          notes.push(`fill ${fd}: ${String((e as Error).message).slice(0, 200)}`);
          await new Promise((r) => setTimeout(r, 3000));
        }
        continue;
      }
      case "post":
        try {
          signature = await postFix(ctx.rpc, ctx.signer, addr, target);
          log(`standby post_fix ${gpu} ${target.day} ${signature}`);
          notes.push(`post_fix ${signature}`);
        } catch (e) {
          notes.push(`post_fix: ${String((e as Error).message).slice(0, 200)}`);
          await new Promise((r) => setTimeout(r, 5000));
        }
        continue;
      case "carry":
        try {
          signature = await carryFix(ctx.rpc, ctx.signer, addr, d.day);
          log(`standby carry_fix ${gpu} ${target.day} ${signature}`);
          notes.push(`carry_fix ${signature}`);
        } catch (e) {
          notes.push(`carry_fix: ${String((e as Error).message).slice(0, 200)}`);
          await new Promise((r) => setTimeout(r, 5000));
        }
        continue;
      case "cannot_carry":
        return { onchain: "skipped", signature, note: "day did not price (CARRY) and the index has no first post yet" };
    }
  }
  return { onchain: "failed", signature, note: notes.join("; ") };
}

export async function runDaily(store: Store, cfg: ReaderConfig, day: string, o: DailyOptions): Promise<DailyRecord> {
  const now = o.now ?? (() => Math.floor(Date.now() / 1000));
  const dayId = dayIdOf(day);
  const rec: DailyRecord = store.daily(day) ?? { day, started_at: now(), finished_at: null, done: false, gpus: {} };
  const token = o.publish ? filesToken() : null;
  if (o.publish && !token) warn("no files PUT token (EMBR_FILES_TOKEN or Keychain embr.files-put-token): evidence not published");
  let ctx: ChainCtx | string | null = null;
  if (o.post) ctx = await chainCtx(cfg);
  if (typeof ctx === "string") warn(`standby disabled: ${ctx}`);

  const gpus = o.gpus ?? GPUS;
  // compute and publish every GPU first, then wait/post for all of them in parallel
  const targets = new Map<GpuId, Postable>();
  const prevDay = dayOfId(dayId - 1);
  for (const gpu of gpus) {
    // the published day-1 file is what the CRE workflow derives this day's carry from
    let prevEvidence: string | null = null;
    try {
      prevEvidence = await getFile(evidencePath(prevDay, gpu), { base: cfg.filesBase });
    } catch (e) {
      warn(`read published ${prevDay} ${gpu} failed, using the local carry: ${String((e as Error).message).slice(0, 200)}`);
    }
    const built = buildDay(store, gpu, day, { seeded: o.seeded, prevEvidence });
    const g: GpuDaily = {
      gpu,
      evidence_hash: built.evidence.evidence_hash,
      median_u: built.fix.median_u,
      status: built.fix.status,
      action: built.fix.action,
      values: built.fix.values,
      held_mask: built.fix.held_mask,
      published: null,
      onchain: null,
      signature: null,
      note: `fresh ${built.fix.fresh} held ${built.fix.held}`,
    };
    let target: Postable | null = postableFromEvidence(built.evidence.text);
    if (token) {
      const r = await publishEvidence(day, gpu, built.evidence.text, { base: cfg.filesBase, token });
      if (r.kind === "stored" || r.kind === "unchanged") {
        g.published = r.kind;
        if (!r.verified) g.note += "; read-back not yet consistent";
      } else if (r.kind === "conflict" && r.remote) {
        // the published file is what the hash on-chain must match: act on it, keep ours locally
        g.published = "unchanged";
        target = postableFromEvidence(r.remote);
        // day D+1 must be built on the carry of the published day, as the CRE workflow does
        store.saveCarry(gpu, day, carryAfterEvidence(r.remote));
        g.evidence_hash = target.evidence_hash;
        g.note += `; published file differs from recompute, using the published one (${target.evidence_hash.slice(0, 12)})`;
        warn(`evidence conflict ${day} ${gpu}: ${r.detail}`);
      } else if (r.kind === "conflict") {
        // different bytes are published but could not be read back: posting our hash would put a
        // hash on-chain that the immutable file can never match, so the standby stands down
        g.published = "failed";
        g.note += "; publish conflict and the published file could not be read: standby will not post";
        warn(`publish ${day} ${gpu}: conflict, published file unreadable`, r);
        target = null;
      } else {
        g.published = "failed";
        g.note += `; publish failed: ${"detail" in r ? r.detail : r.kind}`;
        warn(`publish ${day} ${gpu} failed`, r);
      }
    } else g.published = "skipped";
    log(`daily ${day} ${gpu}: ${built.fix.status} ${built.fix.action} median=${built.fix.median_u} values=${JSON.stringify(built.fix.values)} mask=${built.fix.held_mask} hash=${g.evidence_hash} published=${g.published}`);
    rec.gpus[gpu] = g;
    if (target) targets.set(gpu, target);
    else g.onchain = "skipped";
  }
  store.saveDaily(rec);

  if (ctx && typeof ctx !== "string") {
    const c = ctx;
    const deadline = o.deadline ?? standbyDeadline(dayId, cfg.standbyAtMin);
    await Promise.all(
      [...targets.entries()].map(async ([gpu, t]) => {
        const g = rec.gpus[gpu]!;
        g.onchain = "pending";
        try {
          const r = await standby(store, cfg, c, gpu, t, { wait: o.wait, deadline, now });
          Object.assign(g, { onchain: r.onchain, signature: r.signature, note: `${g.note}; ${r.note}` });
        } catch (e) {
          g.onchain = "failed";
          g.note += `; standby error: ${String((e as Error).message).slice(0, 200)}`;
        }
        log(`standby ${day} ${gpu}: ${g.onchain} ${g.signature ?? ""}`);
        store.saveDaily(rec);
      }),
    );
  } else for (const gpu of gpus) rec.gpus[gpu]!.onchain = "skipped";

  rec.finished_at = now();
  rec.done = true;
  store.saveDaily(rec);
  return rec;
}
