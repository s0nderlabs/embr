// Live API settings, read once from the environment. No secret is ever logged: the RPC URLs
// carry an API key, so only their host is printed (see redactUrl).
import { execFileSync } from "node:child_process";

export interface LiveEnv {
  port: number;
  /** Server-side RPC (Helius, keyed). Never sent to browsers. */
  rpcUrl: string;
  rpcWsUrl: string;
  /** Fallback RPC used when the primary fails (public devnet by default). */
  rpcFallbackUrl: string;
  /** Browser-facing RPC returned by /v1/config (domain-locked key or public devnet). */
  publicRpcHttp: string;
  publicRpcWs: string;
  publicRpcFallbackHttp: string;
  publicRpcFallbackWs: string;
  programId: string;
  evidenceBase: string;
  mcpUrl: string;
  webBase: string;
  privyAppId: string;
  turnstileSiteKey: string | null;
  turnstileSecret: string | null;
  /** Path to the faucet operator keypair JSON (64-byte array). Absent = faucet disabled. */
  faucetKeyPath: string | null;
  /** Requests per IP per hour on POST /v1/faucet. */
  faucetPerIpPerHour: number;
  faucetGlobalPerHour: number;
  /** Agent server (apps/agent) that POST /v1/agent/pair proxies to. */
  agentUrl: string;
  /** Shared with the agent server, sent as x-embr-pair-secret. Unset = POST /v1/agent/pair answers 503. */
  agentPairSecret: string | null;
  /** POST /v1/agent/pair calls per client IP per hour. */
  agentPairPerIpPerHour: number;
  /** Directory for the persisted relay ring, activity and trades (survives restarts). */
  stateDir: string | null;
  /** File whose mtime (or JSON {ts}) is the keeper heartbeat. */
  keeperHeartbeatPath: string | null;
  /** Optional reader state file: {"H100": {"provisional": "4590000", "readsSoFar": 7}, ...}. */
  readerStatePath: string | null;
  /** Addresses excluded from /v1/stats (admin, keeper, faucet, maker), comma separated. */
  ourAddresses: string[];
  refreshMs: number;
  /** Where the pre-launch seeded history lives (packages/sources/seed). */
  seedDir: string;
  /** Disable the WebSocket relay (tests). */
  noWs: boolean;
}

const PUBLIC_DEVNET_HTTP = "https://api.devnet.solana.com";
const PUBLIC_DEVNET_WS = "wss://api.devnet.solana.com";

function keychainHeliusKey(): string | null {
  if (process.platform !== "darwin") return null;
  try {
    const k = execFileSync("security", ["find-generic-password", "-s", "embr.helius-api-key", "-a", "api-key", "-w"], { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
    return k || null;
  } catch {
    return null;
  }
}

export function wsFromHttp(url: string): string {
  return url.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
}

/** "https://devnet.helius-rpc.com/?api-key=..." -> "devnet.helius-rpc.com" (safe to log). */
export function redactUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(bad url)";
  }
}

export function loadEnv(e: Record<string, string | undefined> = process.env): LiveEnv {
  let rpcUrl = e.EMBR_RPC_URL || "";
  if (!rpcUrl) {
    const key = keychainHeliusKey();
    rpcUrl = key ? `https://devnet.helius-rpc.com/?api-key=${key}` : PUBLIC_DEVNET_HTTP;
  }
  const list = (v: string | undefined) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
  return {
    port: Number(e.PORT ?? 8787),
    rpcUrl,
    rpcWsUrl: e.EMBR_RPC_WS_URL || wsFromHttp(rpcUrl),
    rpcFallbackUrl: e.EMBR_RPC_FALLBACK_URL || PUBLIC_DEVNET_HTTP,
    publicRpcHttp: e.EMBR_PUBLIC_RPC_HTTP || PUBLIC_DEVNET_HTTP,
    publicRpcWs: e.EMBR_PUBLIC_RPC_WS || (e.EMBR_PUBLIC_RPC_HTTP ? wsFromHttp(e.EMBR_PUBLIC_RPC_HTTP) : PUBLIC_DEVNET_WS),
    publicRpcFallbackHttp: e.EMBR_PUBLIC_RPC_FALLBACK_HTTP || PUBLIC_DEVNET_HTTP,
    publicRpcFallbackWs: e.EMBR_PUBLIC_RPC_FALLBACK_WS || PUBLIC_DEVNET_WS,
    programId: e.EMBR_PROGRAM_ID || "embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj",
    evidenceBase: (e.EMBR_EVIDENCE_BASE || "https://files.embr.s0nderlabs.com/evidence").replace(/\/$/, ""),
    mcpUrl: e.EMBR_MCP_URL || "https://api.embr.s0nderlabs.com/mcp",
    webBase: (e.EMBR_WEB_BASE || "https://embr.s0nderlabs.com").replace(/\/$/, ""),
    privyAppId: e.EMBR_PRIVY_APP_ID || "cmxacvilz01j60hjmqavbv4cx",
    turnstileSiteKey: e.TURNSTILE_SITE_KEY || null,
    turnstileSecret: e.TURNSTILE_SECRET || null,
    faucetKeyPath: e.EMBR_FAUCET_KEY_PATH || null,
    faucetPerIpPerHour: Number(e.EMBR_FAUCET_PER_IP_PER_HOUR ?? 5),
    faucetGlobalPerHour: Number(e.EMBR_FAUCET_GLOBAL_PER_HOUR ?? 30),
    agentUrl: e.EMBR_AGENT_URL || "http://127.0.0.1:8790",
    agentPairSecret: e.EMBR_AGENT_PAIR_SECRET || null,
    agentPairPerIpPerHour: Number(e.EMBR_AGENT_PAIR_PER_IP_PER_HOUR ?? 10),
    stateDir: e.EMBR_STATE_DIR || null,
    keeperHeartbeatPath: e.EMBR_KEEPER_HEARTBEAT || null,
    readerStatePath: e.EMBR_READER_STATE || null,
    ourAddresses: list(e.EMBR_OUR_ADDRESSES),
    refreshMs: Number(e.EMBR_REFRESH_MS ?? 45_000),
    seedDir: e.EMBR_SEED_DIR || new URL("../../../../packages/sources/seed", import.meta.url).pathname,
    noWs: e.EMBR_NO_WS === "1",
  };
}
