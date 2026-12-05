// Static registry: GPU labels, demo flags, token names for demo mints (which carry no
// Metaplex metadata), and explorer links. Runtime truth (mints, markets) comes from /v1/config
// and /v1/series; this file only names things.
import { EXPLORER_ADDRESS, EXPLORER_MARKET, EXPLORER_TX, REAL_GPUS } from "./constants";
import { monthLabel } from "./format";
import type { ConfigResponse, GpuId, MonthIndex, RealGpuId, Side } from "./types";

export interface GpuInfo {
  id: RealGpuId;
  /** Short display name. */
  label: string;
  /** Long display name. */
  fullName: string;
  vendor: "NVIDIA";
  memory: string;
}

export const GPUS: Record<RealGpuId, GpuInfo> = {
  H100: { id: "H100", label: "H100", fullName: "NVIDIA H100 80GB", vendor: "NVIDIA", memory: "80 GB HBM3" },
  H200: { id: "H200", label: "H200", fullName: "NVIDIA H200 141GB", vendor: "NVIDIA", memory: "141 GB HBM3e" },
  B200: { id: "B200", label: "B200", fullName: "NVIDIA B200 180GB", vendor: "NVIDIA", memory: "180 GB HBM3e" },
};

export function isDemoGpu(id: GpuId): boolean {
  return id.startsWith("d");
}

/** "dH100" -> "H100"; "H200" -> "H200". */
export function realGpuOf(id: GpuId): RealGpuId {
  const r = (isDemoGpu(id) ? id.slice(1) : id) as RealGpuId;
  if (!REAL_GPUS.includes(r)) throw new Error(`registry: unknown gpu "${id}"`);
  return r;
}

/** "H100" or "H100 demo". */
export function gpuLabel(id: GpuId): string {
  return isDemoGpu(id) ? `${GPUS[realGpuOf(id)].label} demo` : GPUS[realGpuOf(id)].label;
}

const MON3 = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Token name, same rule as the Metaplex names ops writes: "embr H100 January 2027 Long" (demo: "embr dH100 December 2026 Long"). */
export function tokenName(gpu: GpuId, month: MonthIndex, side: Side): string {
  return `embr ${gpu} ${monthLabel(month)} ${side === "long" ? "Long" : "Short"}`;
}

/** Token symbol: "H100JAN27L" (10 chars, the Metaplex limit) / "dH100DEC26S" (demo mints carry no Metaplex metadata). */
export function tokenSymbol(gpu: GpuId, month: MonthIndex, side: Side): string {
  const y = String(Math.floor(month / 12) % 100).padStart(2, "0");
  return `${gpu}${MON3[month % 12]}${y}${side === "long" ? "L" : "S"}`;
}

export const USD_TOKEN = { name: "embr test dollar", symbol: "tUSD", decimals: 6 } as const;

type ExplorerTemplates = Pick<ConfigResponse, "explorer">["explorer"];
const DEFAULT_EXPLORER: ExplorerTemplates = { tx: EXPLORER_TX, address: EXPLORER_ADDRESS, market: EXPLORER_MARKET };

/** Solana Explorer link for a transaction. Pass config.explorer to follow the server's templates. */
export function explorerTx(signature: string, t: ExplorerTemplates = DEFAULT_EXPLORER): string {
  return t.tx.replace("{signature}", signature);
}

export function explorerAddress(address: string, t: ExplorerTemplates = DEFAULT_EXPLORER): string {
  return t.address.replace("{address}", address);
}

/** Phoenix market account on the explorer. */
export function explorerMarket(address: string, t: ExplorerTemplates = DEFAULT_EXPLORER): string {
  return t.market.replace("{address}", address);
}
