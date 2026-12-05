// Agent server configuration, all from the environment, with devnet / Mac defaults.
// The RPC URL carries an API key: it is read at runtime and never printed (see scrub()).
import { configFromEnv } from "@embr/client/src/config";
import { homedir } from "node:os";
import { join } from "node:path";
const onLinux = process.platform === "linux";

export interface AgentEnv {
  host: string;
  port: number;
  /** The embr API the read tools call (on the box: http://127.0.0.1:8787). */
  apiUrl: string;
  rpcUrl: string;
  rpcFallbackUrl?: string;
  /** Web app base for approval links. */
  webBase: string;
  /** Public MCP base; a pairing's connector URL is `${mcpPublicUrl}/<token>`. */
  mcpPublicUrl: string;
  /** One keypair file per pairing: `${agentKeysDir}/<owner>/<agent>.json` (mode 600). */
  agentKeysDir: string;
  /** Pays network fees and rent (daily Position, owner ATAs, Approval) for every agent. */
  gasKeyPath: string;
  /** pairings.json (token hashes only) lives here. */
  stateDir: string;
  /** Shared secret the API sends in `x-embr-pair-secret` when proxying POST /v1/agent/pair. Required: main.ts refuses to start without it. */
  pairSecret: string;
  approvalTtlSecs: number;
  slippageBps: number;
  /** Pairings kept per owner; the oldest unfunded ones are dropped first. */
  maxPairingsPerOwner: number;
  /** New pairings per rolling hour, all owners together (disk and keygen bound). */
  maxPairingsPerHour: number;
}

const num = (e: Record<string, string | undefined>, name: string, def: number): number => {
  const v = e[name];
  if (v === undefined || v === "") return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
};

/** Helius devnet URL from the macOS keychain (Mac only), else null. Never printed. */
function keychainRpc(): string | null {
  if (process.platform !== "darwin") return null;
  try {
    const r = Bun.spawnSync(["security", "find-generic-password", "-s", "embr.helius-api-key", "-a", "api-key", "-w"]);
    const key = r.stdout.toString().trim();
    if (r.exitCode === 0 && key) return `https://devnet.helius-rpc.com/?api-key=${key}`;
  } catch {
    /* no keychain */
  }
  return null;
}

export function loadEnv(e: Record<string, string | undefined> = process.env): AgentEnv {
  // the client's rule: EMBR_RPC_URL (here: else the keychain Helius URL) else public devnet, and
  // public devnet as the fallback of any other primary
  const { rpcUrl, fallbackRpcUrl: fb } = configFromEnv({ ...e, EMBR_RPC_URL: e.EMBR_RPC_URL || keychainRpc() || undefined });
  const macKeys = join(homedir(), ".config/embr/keys");
  return {
    host: e.EMBR_AGENT_HOST || "127.0.0.1",
    port: num(e, "EMBR_AGENT_PORT", 8790),
    apiUrl: (e.EMBR_API_URL || "https://api.embr.s0nderlabs.com").replace(/\/+$/, ""),
    rpcUrl,
    rpcFallbackUrl: fb,
    webBase: (e.EMBR_WEB_BASE || "https://embr.s0nderlabs.com").replace(/\/+$/, ""),
    mcpPublicUrl: (e.EMBR_MCP_PUBLIC_URL || "https://api.embr.s0nderlabs.com/mcp").replace(/\/+$/, ""),
    agentKeysDir: e.EMBR_AGENT_KEYS_DIR || (onLinux ? "/etc/embr/secrets/agents" : join(macKeys, "agents")),
    gasKeyPath: e.EMBR_AGENT_GAS_KEY_PATH || (onLinux ? "/etc/embr/secrets/agent-gas.json" : join(macKeys, "agent-gas.json")),
    stateDir: e.EMBR_AGENT_STATE_DIR || (onLinux ? "/var/lib/embr/agent" : join(macKeys, "agents")),
    pairSecret: e.EMBR_AGENT_PAIR_SECRET || "",
    approvalTtlSecs: num(e, "EMBR_AGENT_APPROVAL_TTL_SECS", 86_400),
    slippageBps: num(e, "EMBR_AGENT_SLIPPAGE_BPS", 100),
    maxPairingsPerOwner: num(e, "EMBR_AGENT_MAX_PAIRINGS_PER_OWNER", 10),
    maxPairingsPerHour: num(e, "EMBR_AGENT_MAX_PAIRINGS_PER_HOUR", 200),
  };
}

/** Strip any api key or connector token from text before it reaches a log. */
export function scrub(s: string): string {
  return s.replace(/api-key=[^&\s"']+/gi, "api-key=***").replace(/\/mcp\/[A-Za-z0-9_-]{20,}/g, "/mcp/***");
}
