// Runtime configuration of the reader. Every secret is read at runtime (env first, then the macOS
// Keychain) and never logged.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { GPUS, type GpuId } from "@embr/sources";

export const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
export const FILES_BASE_DEFAULT = "https://files.embr.s0nderlabs.com";
export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";

export interface ReaderConfig {
  dataDir: string;
  filesBase: string;
  posterKeyPath: string;
  addressesPath: string;
  /** daily job time, minutes after 00:00 UTC */
  dailyAtMin: number;
  /** standby deadline, minutes after 00:00 UTC: post or carry if CRE has not posted by then */
  standbyAtMin: number;
  /** poll interval while waiting for the CRE post, ms */
  pollMs: number;
  /** today's provisional values for the live API (EMBR_LIVE_STATE), null = not written */
  livePath: string | null;
}

const expandHome = (p: string) => p.replace(/^~(?=$|\/)/, homedir());

export function loadConfig(env: Record<string, string | undefined> = process.env): ReaderConfig {
  return {
    dataDir: expandHome(env.EMBR_DATA_DIR ?? "/var/lib/embr/readings"),
    filesBase: (env.EMBR_FILES_BASE ?? FILES_BASE_DEFAULT).replace(/\/+$/, ""),
    posterKeyPath: expandHome(env.EMBR_POSTER_KEY ?? "~/.config/embr/keys/poster-standby.json"),
    addressesPath: expandHome(env.EMBR_ADDRESSES ?? join(REPO_ROOT, "ops", "addresses.devnet.json")),
    dailyAtMin: Number(env.EMBR_DAILY_AT_MIN ?? 30),
    standbyAtMin: Number(env.EMBR_STANDBY_AT_MIN ?? 90),
    pollMs: Number(env.EMBR_POLL_MS ?? 60_000),
    livePath: env.EMBR_LIVE_STATE ? expandHome(env.EMBR_LIVE_STATE) : null,
  };
}

/** Read a macOS Keychain generic password; null when absent or not on macOS. Never logged. */
export function keychain(service: string, account: string): string | null {
  if (process.platform !== "darwin") return null;
  const r = Bun.spawnSync(["security", "find-generic-password", "-s", service, "-a", account, "-w"], { stderr: "ignore" });
  if (r.exitCode !== 0) return null;
  const v = r.stdout.toString().trim();
  return v.length > 0 ? v : null;
}

/** RPC URL: EMBR_RPC_URL, else Helius devnet with the key from the Keychain, else public devnet. */
export function rpcUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.EMBR_RPC_URL) return env.EMBR_RPC_URL;
  const k = keychain("embr.helius-api-key", "api-key");
  return k ? `https://devnet.helius-rpc.com/?api-key=${k}` : PUBLIC_DEVNET_RPC;
}

/** Bearer token for PUTs to the files Worker: EMBR_FILES_TOKEN, else the Keychain. */
export function filesToken(env: Record<string, string | undefined> = process.env): string | null {
  return env.EMBR_FILES_TOKEN ?? keychain("embr.files-put-token", "put-token");
}

/** Redact query strings (API keys) from a URL before it is logged. */
export function redactUrl(u: string): string {
  const i = u.indexOf("?");
  return i < 0 ? u : u.slice(0, i) + "?<redacted>";
}

/** On-chain 8-byte gpu_id for a real GPU: ASCII, zero padded ("H100\0\0\0\0"). */
export function gpuIdBytes(id: string): Uint8Array {
  if (id.length === 0 || id.length > 8 || !/^[\x20-\x7e]+$/.test(id)) throw new Error(`bad gpu id ${id}`);
  const b = new Uint8Array(8);
  for (let i = 0; i < id.length; i++) b[i] = id.charCodeAt(i);
  return b;
}

export interface Addresses {
  /** GpuIndex account per GPU, when ops/addresses.devnet.json lists it */
  gpuIndex: Partial<Record<string, string>>;
  config?: string;
  raw: unknown;
}

/**
 * Read ops/addresses.devnet.json (written by the ops lane). Tolerant of its exact shape: looks for
 * a `gpus` (or `gpuIndexes`) map whose entries are an address string or an object with `gpuIndex`
 * / `address` / `index`.
 */
export function loadAddresses(path: string): Addresses | null {
  if (!existsSync(path)) return null;
  const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  const out: Addresses = { gpuIndex: {}, raw };
  const pick = (v: unknown): string | undefined => {
    if (typeof v === "string") return v;
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      for (const k of ["gpuIndex", "gpu_index", "address", "index", "pda"]) if (typeof o[k] === "string") return o[k] as string;
    }
    return undefined;
  };
  for (const key of ["gpus", "gpuIndexes", "gpu_indexes", "gpuIndex"]) {
    const m = raw[key];
    if (m && typeof m === "object" && !Array.isArray(m)) {
      for (const [g, v] of Object.entries(m as Record<string, unknown>)) {
        const a = pick(v);
        if (a) out.gpuIndex[g] = a;
      }
    } else if (Array.isArray(m)) {
      for (const v of m) {
        const o = v as Record<string, unknown>;
        const id = (o.id ?? o.gpu ?? o.gpuId) as string | undefined;
        const a = pick(o);
        if (id && a) out.gpuIndex[id] = a;
      }
    }
  }
  if (typeof raw.config === "string") out.config = raw.config;
  return out;
}

export const REAL_GPUS: readonly GpuId[] = GPUS;
