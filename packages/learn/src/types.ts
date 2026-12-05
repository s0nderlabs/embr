// Wire shapes for the Learn routes. These mirror packages/client/src/types.ts (the UI
// contract, docs/CONTRACT.md section 5) field for field. They are copied, not imported,
// so this package has no workspace dependency; the loader tests pin them to the client
// fixtures so any drift fails a test.
//
//   GET /v1/learn/who-runs-on-what -> WhoRunsOnWhat
//   GET /v1/news?gpu=              -> NewsItem[]
//   GET /v1/phoenix/compute-chain  -> ComputeChainResponse

export type RealGpuId = "H100" | "H200" | "B200";
export const REAL_GPU_IDS: readonly RealGpuId[] = ["H100", "H200", "B200"];

/** Micro-dollars as a decimal string of an integer, e.g. "4590000" = $4.59. */
export type Micro = string;
/** Unix seconds. */
export type Ts = number;

export type Confidence = "confirmed" | "reported";
export type FundingPayer = "longs" | "shorts" | "none";

export interface LearnChip {
  chip: string;
  /** Non-null only for GPUs embr lists (H100, H200, B200; GB200 counts as B200). */
  gpuId: RealGpuId | null;
  clouds: string[];
  source: string;
  sourceUrl: string;
  asOf: string; // YYYY-MM-DD
  confidence: Confidence;
}
export interface LearnLab {
  lab: string;
  displayName: string;
  hero: boolean;
  heroOrder: number;
  models: string[];
  chips: LearnChip[];
}
export interface WhoRunsOnWhat {
  asOf: string;
  labs: LearnLab[];
}

export interface NewsItem {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  summary: string;
  url: string;
  source: string;
  gpus: RealGpuId[];
}

export interface ComputeChainMarket {
  symbol: string;
  name: string;
  mark: Micro;
  /** Signed percent as a decimal string, e.g. "-1.42". */
  change24h: string;
  /** Signed annualized funding percent. Negative = shorts pay longs. */
  fundingAnnualPct: string;
  /** What a $1,000 position pays (or earns) per day at this funding, micro-dollars, unsigned. */
  per1000PerDay: Micro;
  payer: FundingPayer;
  sentence: string;
}
export interface TwoWaysRow {
  venue: "embr" | "phoenix";
  title: string;
  line: string;
  href: string;
}
export interface ComputeChainResponse {
  asOf: Ts;
  marketOpen: boolean;
  weekendNote?: string;
  markets: ComputeChainMarket[];
  twoWays: TwoWaysRow[];
  credit: string;
}
