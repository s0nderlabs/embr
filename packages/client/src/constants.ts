// Constants (docs/DESIGN.md section 1), ids, URL templates and fixed UI copy.
import type { CreCopy, GpuId, RealGpuId } from "./types";

// Protocol constants (U, LOT, TRADE_LOT, TICK, GRID, P_MIN, P_MAX, MAX_Q, RING, MAX_VALUES) are
// defined once in math.ts and re-exported here, so `export *` of both modules stays unambiguous.
export { U, LOT, TRADE_LOT, TICK, GRID, P_MIN, P_MAX, MAX_Q, RING, MAX_VALUES } from "./math";
export const DECIMALS = 6;

/** Bumped on every additive change to docs/CONTRACT.md; breaking changes also bump CLIENT_VERSION. */
export const CONTRACT_VERSION = 1;
/** Version of this client package; `/v1/config` returns the same value as `clientVersion`. */
export const CLIENT_VERSION = "0.1.0";

export const PROGRAM_ID = "embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj";
/** Phoenix Legacy (phoenix-v1) program, same id on devnet and mainnet. */
export const PHOENIX_PROGRAM_ID = "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY";

export const REAL_GPUS: readonly RealGpuId[] = ["H100", "H200", "B200"];
export const DEFAULT_GPU: RealGpuId = "H100";
export const DEMO_GPU: GpuId = "dH100";

export const REAL_DAY_SECS = 86_400;
export const DEMO_DAY_SECS = 600;

export const API_BASE_PROD = "https://api.embr.s0nderlabs.com";
export const API_BASE_MOCK = "http://localhost:8787";

export const EXPLORER_TX = "https://explorer.solana.com/tx/{signature}?cluster=devnet";
export const EXPLORER_ADDRESS = "https://explorer.solana.com/address/{address}?cluster=devnet";
export const EXPLORER_MARKET = "https://explorer.solana.com/address/{address}?cluster=devnet";

/** Chainlink CRE wording, verbatim. Do not paraphrase in the UI. */
export const CRE_COPY: CreCopy = {
  badge: "Chainlink CRE",
  line: "Posted by embr's Chainlink CRE workflow.",
  tooltip:
    "A Chainlink CRE workflow reads each cloud's posted price, computes the median and writes it on-chain. For this hackathon it runs with the CRE CLI (simulate and broadcast to devnet), not a live Chainlink network. Anyone can recompute it from the evidence file.",
  standby: "Posted by embr's standby keeper (the CRE run was missed).",
};

/** SSE: keepalive comment interval and server resume ring size. */
export const SSE_KEEPALIVE_SECS = 15;
export const SSE_RING = 500;
