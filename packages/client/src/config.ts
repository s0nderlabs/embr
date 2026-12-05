// Client configuration and the RPC factory with a 429 fallback.
//
// The UI gets its RPC URLs from GET /v1/config (rpcHttp = Helius browser key, rpcFallbackHttp =
// OrbitFlare); scripts and the keeper pass EMBR_RPC_URL / EMBR_RPC_FALLBACK_URL. Keys are never
// hard-coded here.
import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  isSolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type RpcTransport,
} from "@solana/kit";
import { PHOENIX_PROGRAM_ID, PROGRAM_ID } from "./constants";
import type { EmbrRpc } from "./decode";
import type { ConfigResponse } from "./types";

export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";

export interface ClientConfig {
  /** Primary JSON-RPC URL (Helius). */
  rpcUrl: string;
  /** Used when the primary answers 429 or cannot be reached (OrbitFlare, else public devnet). */
  fallbackRpcUrl?: string;
  commitment: "processed" | "confirmed" | "finalized";
  /** Compute unit limit = ceil(simulated units * cuMargin). Default 1.1 (+10%). */
  cuMargin: number;
  /** Optional priority fee in micro-lamports per CU (0 = none, the devnet default). */
  computeUnitPriceMicroLamports: bigint;
  /** How many times buildAndSend rebuilds with a fresh blockhash after expiry. Default 3. */
  maxSendAttempts: number;
  /** How long a 429 keeps the primary benched before trying it again (ms). Default 20_000. */
  rateLimitCooldownMs: number;
}

export const DEFAULT_CONFIG: Omit<ClientConfig, "rpcUrl"> = {
  commitment: "confirmed",
  cuMargin: 1.1,
  computeUnitPriceMicroLamports: 0n,
  maxSendAttempts: 3,
  rateLimitCooldownMs: 20_000,
};

/** Build a full config from partial input (rpcUrl required). */
export function makeConfig(c: Partial<ClientConfig> & { rpcUrl: string }): ClientConfig {
  return { ...DEFAULT_CONFIG, ...c };
}

/**
 * Config from the API's /v1/config payload. The program ids are compiled into this client (PDAs,
 * owner checks, error mapping and the Codama instruction builders all use PROGRAM_ID and
 * PHOENIX_PROGRAM_ID), so an API that serves different ids is a version mismatch: fail loudly
 * instead of silently deriving wrong addresses.
 */
export function configFromApi(cfg: Pick<ConfigResponse, "rpcHttp" | "rpcFallbackHttp" | "programId" | "phoenixProgramId">): ClientConfig {
  if (cfg.programId !== PROGRAM_ID) throw new Error(`API serves embr program ${cfg.programId}, this client is built for ${PROGRAM_ID}`);
  if (cfg.phoenixProgramId !== PHOENIX_PROGRAM_ID)
    throw new Error(`API serves Phoenix program ${cfg.phoenixProgramId}, this client is built for ${PHOENIX_PROGRAM_ID}`);
  return makeConfig({ rpcUrl: cfg.rpcHttp, fallbackRpcUrl: cfg.rpcFallbackHttp || undefined });
}

/** Config from env (Bun / Node scripts): EMBR_RPC_URL, EMBR_RPC_FALLBACK_URL (default public devnet). */
export function configFromEnv(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): ClientConfig {
  const rpcUrl = env.EMBR_RPC_URL || PUBLIC_DEVNET_RPC;
  const fb = env.EMBR_RPC_FALLBACK_URL || (rpcUrl === PUBLIC_DEVNET_RPC ? undefined : PUBLIC_DEVNET_RPC);
  return makeConfig({ rpcUrl, fallbackRpcUrl: fb });
}

/** HTTP status of a kit transport error, if it is one. */
export function httpStatusOf(e: unknown): number | null {
  if (isSolanaError(e, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) return e.context.statusCode;
  return null;
}

/** True for errors that mean "try the other endpoint": 429, 5xx, or a network failure. */
export function isRetryableTransportError(e: unknown): boolean {
  const s = httpStatusOf(e);
  if (s !== null) return s === 429 || s >= 500;
  // fetch() network failures surface as TypeError (browser, Bun, Node).
  return e instanceof TypeError;
}

export interface FallbackTransportOptions {
  primary: RpcTransport;
  fallback?: RpcTransport;
  cooldownMs?: number;
  /** Retries (with backoff) when no fallback exists or both endpoints refuse. Default 3. */
  retries?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onSwitch?: (to: "primary" | "fallback", reason: string) => void;
}

/**
 * A transport that sends to the primary and, on 429 / 5xx / network failure, to the fallback.
 * After a 429 the primary is benched for `cooldownMs` so a rate-limited key is not hammered.
 * With no fallback (or both failing) it backs off 400 ms, 800 ms, 1600 ms between attempts.
 */
export function createFallbackTransport(o: FallbackTransportOptions): RpcTransport {
  const cooldown = o.cooldownMs ?? 20_000;
  const retries = o.retries ?? 3;
  const now = o.now ?? (() => Date.now());
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let benchedUntil = 0;
  return (async (...args: Parameters<RpcTransport>) => {
    let last: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const order: ("primary" | "fallback")[] =
        o.fallback && now() < benchedUntil ? ["fallback", "primary"] : o.fallback ? ["primary", "fallback"] : ["primary"];
      for (const which of order) {
        const t = which === "primary" ? o.primary : o.fallback!;
        try {
          return await t(...args);
        } catch (e) {
          last = e;
          if (!isRetryableTransportError(e)) throw e;
          if (which === "primary" && httpStatusOf(e) === 429) {
            benchedUntil = now() + cooldown;
            o.onSwitch?.("fallback", "429");
          }
        }
      }
      if (attempt < retries) await sleep(400 * 2 ** attempt);
    }
    throw last;
  }) as RpcTransport;
}

/** The RPC client every action and preview uses: primary with a 429 / outage fallback. */
export function createEmbrRpc(c: Pick<ClientConfig, "rpcUrl" | "fallbackRpcUrl"> & Partial<Pick<ClientConfig, "rateLimitCooldownMs">>): EmbrRpc {
  const primary = createDefaultRpcTransport({ url: c.rpcUrl });
  const fallback = c.fallbackRpcUrl ? createDefaultRpcTransport({ url: c.fallbackRpcUrl }) : undefined;
  return createSolanaRpcFromTransport(createFallbackTransport({ primary, fallback, cooldownMs: c.rateLimitCooldownMs })) as EmbrRpc;
}
