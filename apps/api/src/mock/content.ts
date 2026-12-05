// Static content for the mock: cloud panels, Learn data, news and the Phoenix compute-chain strip.
// ALL OF THIS IS FIXTURE DATA. Cloud prices are illustrative (shaped so the medians land on the
// plan's example values), news items are placeholders on example.com, and the Learn entries are
// summaries to be replaced by data/learn/*.json from the data lane. Nothing here is a claim.
import type { ComputeChainMarket, LearnLab, NewsItem, RealGpuId, TwoWaysRow } from "@embr/client/src/types";

export interface CloudDef {
  cloud: string;
  label: string;
  url: string;
  /** Illustrative list price in dollars per GPU-hour; null = this cloud does not list the GPU. */
  price: Partial<Record<RealGpuId, number>>;
  /** "beside": shown next to the index, not in the median (dynamic pricing). */
  beside?: boolean;
}

export const CLOUDS: CloudDef[] = [
  { cloud: "verda", label: "Verda", url: "https://verda.com/pricing", price: { H100: 2.29, H200: 2.99, B200: 3.99 }, beside: true },
  { cloud: "nebius", label: "Nebius", url: "https://nebius.com/prices", price: { H100: 4.5, H200: 5.2, B200: 7.4 } },
  { cloud: "lambda", label: "Lambda", url: "https://lambda.ai/pricing", price: { H100: 3.99, H200: 4.85, B200: 6.25 } },
  { cloud: "coreweave", label: "CoreWeave", url: "https://www.coreweave.com/pricing", price: { H100: 6.16, H200: 7.1, B200: 9.1 } },
  { cloud: "civo", label: "Civo", url: "https://www.civo.com/pricing", price: { H100: 4.68, H200: 6.3 } },
  { cloud: "hyperstack", label: "Hyperstack", url: "https://www.hyperstack.cloud/gpu-pricing", price: { H100: 4.59, H200: 5.4, B200: 8.0 } },
];
// Medians of the in-median clouds: H100 $4.59 (n=5, full), H200 $5.40 (n=5, full), B200 $7.70 (n=4, degraded).

export const METHOD_TEXT =
  "Every day embr reads each listed cloud's public on-demand price for one GPU-hour, at least 12 times. " +
  "A cloud counts for the day if its price held for the day. The daily value is the median of the counted clouds, " +
  "rounded to the cent. Five or more clouds: full. Three or four: degraded. Fewer: not posted (the day is carried). " +
  "The fix is posted at 00:30 UTC by embr's Chainlink CRE workflow, or by the standby keeper if that run is missed. " +
  "The evidence file for every day is public and its hash is on-chain, so anyone can recompute the value. (Mock text.)";

export const LABS: LearnLab[] = [
  {
    lab: "Anthropic",
    displayName: "Claude",
    hero: true,
    heroOrder: 1,
    models: ["Claude"],
    chips: [
      { chip: "AWS Trainium", gpuId: null, clouds: ["AWS"], source: "Fixture", sourceUrl: "https://example.com/fixture/anthropic-trainium", asOf: "2026-12-01", confidence: "reported" },
      { chip: "Google TPU", gpuId: null, clouds: ["Google Cloud"], source: "Fixture", sourceUrl: "https://example.com/fixture/anthropic-tpu", asOf: "2026-12-01", confidence: "reported" },
      { chip: "NVIDIA H100", gpuId: "H100", clouds: ["Azure"], source: "Fixture", sourceUrl: "https://example.com/fixture/anthropic-nvidia", asOf: "2026-12-01", confidence: "reported" },
    ],
  },
  {
    lab: "OpenAI",
    displayName: "ChatGPT",
    hero: true,
    heroOrder: 2,
    models: ["GPT"],
    chips: [
      { chip: "NVIDIA H100", gpuId: "H100", clouds: ["Azure", "CoreWeave", "Oracle"], source: "Fixture", sourceUrl: "https://example.com/fixture/openai-h100", asOf: "2026-12-01", confidence: "reported" },
      { chip: "NVIDIA B200", gpuId: "B200", clouds: ["Azure", "Oracle"], source: "Fixture", sourceUrl: "https://example.com/fixture/openai-b200", asOf: "2026-12-01", confidence: "reported" },
    ],
  },
  {
    lab: "xAI",
    displayName: "Grok",
    hero: true,
    heroOrder: 3,
    models: ["Grok"],
    chips: [
      { chip: "NVIDIA H100", gpuId: "H100", clouds: ["Own data center"], source: "Fixture", sourceUrl: "https://example.com/fixture/xai-h100", asOf: "2026-12-01", confidence: "reported" },
      { chip: "NVIDIA H200", gpuId: "H200", clouds: ["Own data center"], source: "Fixture", sourceUrl: "https://example.com/fixture/xai-h200", asOf: "2026-12-01", confidence: "reported" },
    ],
  },
  {
    lab: "Google DeepMind",
    displayName: "Gemini",
    hero: true,
    heroOrder: 4,
    models: ["Gemini"],
    chips: [
      { chip: "Google TPU", gpuId: null, clouds: ["Google Cloud"], source: "Fixture", sourceUrl: "https://example.com/fixture/google-tpu", asOf: "2026-12-01", confidence: "reported" },
    ],
  },
  {
    lab: "Meta",
    displayName: "Llama",
    hero: false,
    heroOrder: 5,
    models: ["Llama"],
    chips: [
      { chip: "NVIDIA H100", gpuId: "H100", clouds: ["Own data center"], source: "Fixture", sourceUrl: "https://example.com/fixture/meta-h100", asOf: "2026-12-01", confidence: "reported" },
    ],
  },
];

export const NEWS: NewsItem[] = [
  { id: "n1", date: "2026-12-06", title: "Fixture: a cloud lowers its H100 on-demand price", summary: "Placeholder item. A cloud provider cut its listed H100 hourly price; the index uses list prices, so this can move the median.", url: "https://example.com/fixture/news-1", source: "Fixture Wire", gpus: ["H100"] },
  { id: "n2", date: "2026-12-05", title: "Fixture: new B200 capacity listed on a public price page", summary: "Placeholder item. More clouds listing B200 means more reads for the B200 index.", url: "https://example.com/fixture/news-2", source: "Fixture Wire", gpus: ["B200"] },
  { id: "n3", date: "2026-12-04", title: "Fixture: H200 availability widens in two regions", summary: "Placeholder item about H200 supply. Context only; the index reads posted prices, not availability.", url: "https://example.com/fixture/news-3", source: "Fixture Daily", gpus: ["H200"] },
  { id: "n4", date: "2026-12-03", title: "Fixture: a lab announces a new model trained on GPUs", summary: "Placeholder item. Which chips a lab uses is context; it does not move a chip's rental price on its own.", url: "https://example.com/fixture/news-4", source: "Fixture Daily", gpus: ["H100", "B200"] },
  { id: "n5", date: "2026-12-02", title: "Fixture: reserved-instance discounts and the list price", summary: "Placeholder explainer on why embr uses on-demand list prices and not negotiated rates.", url: "https://example.com/fixture/news-5", source: "Fixture Explainers", gpus: [] },
  { id: "n6", date: "2026-12-01", title: "Fixture: chipmaker earnings date announced", summary: "Placeholder item for the Phoenix strip calendar. Company results are context, not a GPU-hour price.", url: "https://example.com/fixture/news-6", source: "Fixture Wire", gpus: [] },
];

export const COMPUTE_CHAIN: ComputeChainMarket[] = [
  { symbol: "NVDA", name: "NVIDIA", mark: "182450000", change24h: "1.12", fundingAnnualPct: "-3.10", per1000PerDay: "84931", payer: "shorts", sentence: "Shorts pay longs about $0.08 a day per $1,000." },
  { symbol: "AMD", name: "AMD", mark: "214300000", change24h: "-0.84", fundingAnnualPct: "5.20", per1000PerDay: "142465", payer: "longs", sentence: "Longs pay shorts about $0.14 a day per $1,000." },
  { symbol: "CRWV", name: "CoreWeave", mark: "96120000", change24h: "2.65", fundingAnnualPct: "11.40", per1000PerDay: "312328", payer: "longs", sentence: "Longs pay shorts about $0.31 a day per $1,000." },
  { symbol: "NBIS", name: "Nebius", mark: "104870000", change24h: "-1.42", fundingAnnualPct: "0.00", per1000PerDay: "0", payer: "none", sentence: "Nobody pays funding right now." },
];

export const TWO_WAYS: TwoWaysRow[] = [
  { venue: "embr", title: "The GPU-hour itself", line: "Lock or earn the daily rental price of an H100, H200 or B200. Paid daily, fully backed.", href: "/trade/H100" },
  { venue: "phoenix", title: "Companies in the chain", line: "Perps on NVDA, AMD, CRWV and NBIS on Phoenix. Context only: a company's price is not a GPU-hour price.", href: "https://phoenix.trade" },
];
