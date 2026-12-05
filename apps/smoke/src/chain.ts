// API config, RPC and the reads the page needs (balances, the live demo month, open positions).
import {
  ata,
  configFromApi,
  createApi,
  createEmbrRpc,
  decodeTokenAccount,
  fetchRawMany,
  type ConfigResponse,
  type EmbrRpc,
  type PositionItem,
  type SeriesItem,
} from "@embr/client";

export const API_BASE = (import.meta.env.VITE_EMBR_API as string | undefined) ?? "https://api.embr.s0nderlabs.com";
export const api = createApi({ baseUrl: API_BASE });

export interface Env {
  cfg: ConfigResponse;
  rpc: EmbrRpc;
}

let envP: Promise<Env> | null = null;
export function loadEnv(): Promise<Env> {
  envP ??= (async () => {
    const cfg = await api.config();
    const rpc = createEmbrRpc(configFromApi(cfg));
    return { cfg, rpc };
  })();
  envP.catch(() => (envP = null));
  return envP;
}

export interface Balances {
  sol: bigint;
  usd: bigint;
}

export async function loadBalances(env: Env, owner: string): Promise<Balances> {
  const [lamports, [usdRaw]] = await Promise.all([
    env.rpc.getBalance(owner as never, { commitment: "confirmed" }).send(),
    fetchRawMany(env.rpc, [ata(owner, env.cfg.usdMint)]),
  ]);
  return { sol: BigInt(lamports.value), usd: usdRaw ? decodeTokenAccount(usdRaw.data).amount : 0n };
}

/** The demo month that is open for trading now (demo GPU, active, both Phoenix markets set). */
export async function liveDemoSeries(env: Env): Promise<SeriesItem> {
  const gpu = env.cfg.demoId ?? "dH100";
  const list = await api.series({ gpu });
  const open = list.filter((s) => s.status === "active" && s.markets.long && s.k < s.n).sort((a, b) => b.month - a.month);
  const pick = open[0];
  if (!pick) throw new Error(`no open ${gpu} demo month with a Phoenix market right now (the keeper rolls months; try again in a minute)`);
  return pick;
}

export async function openPositions(owner: string): Promise<PositionItem[]> {
  const all = await api.positions(owner);
  return all.filter((p) => !p.closed);
}
