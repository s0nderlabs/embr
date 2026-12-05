// The clouds embr reads, their pages and parsers, and which clouds price which GPU.
// Every input is a posted on-demand list price in USD per GPU-hour.
// Never inputs (refused or not list prices): Runpod, CCIR, Crusoe, Ornn, price trackers, EUR clouds.

import { civo } from "./parsers/civo";
import { coreweave } from "./parsers/coreweave";
import { hyperstack } from "./parsers/hyperstack";
import { lambda } from "./parsers/lambda";
import { nebius } from "./parsers/nebius";
import { verda } from "./parsers/verda";
import type { CloudId, CloudParser, GpuId } from "./types";

export interface CloudInfo {
  id: CloudId;
  name: string;
  url: string;
  parser: CloudParser;
  rule: string;
}

export const CLOUD_INFO: Record<CloudId, CloudInfo> = {
  verda: {
    id: "verda",
    name: "Verda",
    url: "https://api.verda.com/v1/instance-types",
    parser: verda,
    rule: "JSON row with model equal to the GPU; 8-GPU row else 1-GPU row; price_per_hour / GPUs",
  },
  nebius: {
    id: "nebius",
    name: "Nebius",
    url: "https://docs.nebius.com/compute/resources/pricing.md",
    parser: nebius,
    rule: "USD tab of each 'NVIDIA <GPU> NVLink' section; on-demand row, Preemptible rows skipped; dated block in force at fetch time; all platform sections agree",
  },
  lambda: {
    id: "lambda",
    name: "Lambda",
    url: "https://lambda.ai/pricing",
    parser: lambda,
    rule: "Instances table, 8x tab row (NVIDIA HGX <GPU>) else 1x tab row; price per GPU-hour as posted; unknown row names refused",
  },
  coreweave: {
    id: "coreweave",
    name: "CoreWeave",
    url: "https://www.coreweave.com/pricing",
    parser: coreweave,
    rule: "GPU instances table, North America region when labelled; 'NVIDIA HGX <GPU>' row; on-demand instance price / GPU count",
  },
  civo: {
    id: "civo",
    name: "Civo",
    url: "https://www.civo.com/pricing",
    parser: civo,
    rule: "table found by its caption 'NVIDIA <GPU> ... GPU pricing'; 8x row else 1x row; on-demand hourly price / GPU count; N/A = not rentable",
  },
  hyperstack: {
    id: "hyperstack",
    name: "Hyperstack",
    url: "https://www.hyperstack.cloud/gpu-pricing",
    parser: hyperstack,
    rule: "'On-Demand GPU Pricing' card only; rows 'NVIDIA H100 SXM', 'NVIDIA H200 SXM', 'NVIDIA B200'; per-GPU hourly price",
  },
};

/** Which clouds count for each GPU. Order is fixed and is the order of the values array. */
export const PANELS: Record<GpuId, CloudId[]> = {
  H100: ["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"],
  // Lambda has never listed H200 instances.
  H200: ["verda", "nebius", "coreweave", "civo", "hyperstack"],
  // Civo lists B200 as N/A (NOT_RENTABLE) today; it counts automatically if it ever posts a price.
  B200: ["verda", "nebius", "lambda", "coreweave", "civo", "hyperstack"],
};

export const EXCLUDED = ["runpod", "ccir", "crusoe", "ornn", "price trackers", "EUR-priced clouds"] as const;

export const USER_AGENT = "embr-reader/0.1 (+https://embr.s0nderlabs.com)";
