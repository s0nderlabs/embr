// Keeper and ops configuration, all from the environment (with devnet defaults).
// The RPC URL carries an API key: it is read at runtime and never printed (see scrub()).
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export const KEYS_DIR = process.env.EMBR_KEYS_DIR ?? join(homedir(), ".config/embr/keys");
export const keyPath = (name: string) => join(KEYS_DIR, `${name}.json`);

export const PUBLIC_DEVNET = "https://api.devnet.solana.com";

let cachedUrl: string | null = null;

/** EMBR_RPC_URL, else the Helius devnet URL built from the macOS keychain, else public devnet. */
export function rpcUrl(): string {
  if (cachedUrl) return cachedUrl;
  if (process.env.EMBR_RPC_URL) return (cachedUrl = process.env.EMBR_RPC_URL);
  try {
    const r = Bun.spawnSync(["security", "find-generic-password", "-s", "embr.helius-api-key", "-a", "api-key", "-w"]);
    const key = r.stdout.toString().trim();
    if (r.exitCode === 0 && key) return (cachedUrl = `https://devnet.helius-rpc.com/?api-key=${key}`);
  } catch {
    // not macOS or no keychain entry: fall through
  }
  return (cachedUrl = PUBLIC_DEVNET);
}

/** Strip any api key from text before it reaches a log. */
export function scrub(s: string): string {
  return s.replace(/api-key=[^&\s"']+/gi, "api-key=***");
}

const num = (name: string, def: number): number => {
  const v = process.env[name];
  if (v === undefined || v === "") return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
};
const bool = (name: string, def: boolean): boolean => {
  const v = process.env[name];
  if (v === undefined || v === "") return def;
  return v === "1" || v.toLowerCase() === "true";
};

/** The committed address book (pubkeys only): the read-only seed for the writable copy below. */
export const ADDRESSES_SEED_FILE =
  process.env.EMBR_ADDRESSES_SEED ?? new URL("../../../ops/addresses.devnet.json", import.meta.url).pathname;

/**
 * Writable state dir for the live address book. Linux (the AWS deploy, ProtectSystem=strict):
 * /var/lib/embr/keeper. Elsewhere (the Mac): the repo's ops/ dir, so the live book IS the seed.
 */
export const STATE_DIR =
  process.env.EMBR_STATE_DIR ?? (process.platform === "linux" ? "/var/lib/embr/keeper" : dirname(ADDRESSES_SEED_FILE));

/** The live address book the keeper and ops scripts read and write (seeded from ADDRESSES_SEED_FILE). */
export const ADDRESSES_FILE = process.env.EMBR_ADDRESSES ?? join(STATE_DIR, basename(ADDRESSES_SEED_FILE));

export interface KeeperEnv {
  keeperKey: string;
  adminKey: string;
  /** Roles to run (comma list): maker, crank, demo, intents. */
  roles: Set<string>;
  /** Main loop tick. */
  tickSecs: number;
  /** Maker: refresh quotes at least this often (also after every fix). */
  quoteRefreshSecs: number;
  /** Maker: total spread around fair value in basis points (100 = 1%). */
  spreadBps: number;
  /** Maker: size per level in base atoms (multiple of TRADE_LOT). */
  levelSize: bigint;
  /** Maker: price levels per side. */
  levels: number;
  /** Maker: extra ticks between levels. */
  levelStepTicks: bigint;
  /** Maker: quotes expire after this many seconds if not refreshed. */
  quoteTtlSecs: number;
  /** Maker: keep at least this many tokens of each side in the wallet (base atoms). */
  inventoryTarget: bigint;
  /** Crank: smallest claim worth a transaction (micro-dollars). */
  minClaim: bigint;
  /** Crank: positions per claim_many transaction. */
  claimBatch: number;
  /** Demo: list the next month when this many demo days (or fewer) remain. */
  listLeadDays: number;
  /** Demo: gpu id of the demo index. */
  demoGpu: string;
  /** Demo: wait this long after a demo day ends before posting it (the CRE run may land first). */
  demoPostDelaySecs: number;
  /** Demo: also roll (settle, tombstone) finished months. */
  demoRoll: boolean;
}

export function keeperEnv(): KeeperEnv {
  const levelSize = BigInt(process.env.EMBR_LEVEL_SIZE ?? "50000000"); // 50 tokens: two levels fill the default 100-hour sentence
  if (levelSize % 10_000n !== 0n) throw new Error("EMBR_LEVEL_SIZE must be a multiple of TRADE_LOT (10_000)");
  return {
    keeperKey: process.env.EMBR_KEEPER_KEY ?? keyPath("keeper"),
    adminKey: process.env.EMBR_ADMIN_KEY ?? keyPath("embr-admin-devnet"),
    roles: new Set((process.env.EMBR_ROLES ?? "maker,crank,demo,intents").split(",").map((s) => s.trim()).filter(Boolean)),
    tickSecs: num("EMBR_TICK_SECS", 20),
    quoteRefreshSecs: num("EMBR_QUOTE_REFRESH_SECS", 180),
    spreadBps: num("EMBR_SPREAD_BPS", 100),
    levelSize,
    levels: num("EMBR_LEVELS", 2),
    levelStepTicks: BigInt(num("EMBR_LEVEL_STEP_TICKS", 2)),
    quoteTtlSecs: num("EMBR_QUOTE_TTL_SECS", 900),
    // twice what the asks show (levels x levelSize), so a refill at half still covers every level
    inventoryTarget: BigInt(process.env.EMBR_INVENTORY_TARGET ?? String(2n * BigInt(num("EMBR_LEVELS", 2)) * levelSize)),
    minClaim: BigInt(process.env.EMBR_MIN_CLAIM ?? "10000"), // $0.01
    claimBatch: num("EMBR_CLAIM_BATCH", 8),
    listLeadDays: num("EMBR_LIST_LEAD_DAYS", 3),
    demoGpu: process.env.EMBR_DEMO_GPU ?? "dH100",
    demoPostDelaySecs: num("EMBR_DEMO_POST_DELAY_SECS", 30),
    demoRoll: bool("EMBR_DEMO_ROLL", true),
  };
}
