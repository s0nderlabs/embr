// Recorded-devnet test harness: a fake RPC that serves the accounts in fixtures/devnet.json and a
// fake fetch that serves the recorded embr API answers, so the tools run exactly as on devnet.
import { createApi } from "@embr/client/src/api";
import type { EmbrRpc } from "@embr/client/src/decode";
import fx from "./fixtures/devnet.json";
import type { ExecApproval, ExecTrade, ToolContext, TradeExecutor } from "../src/tools";

export const FX = fx as unknown as {
  now: number;
  slot: string;
  owner: string;
  agent: string;
  approval: string;
  series: string;
  accounts: Record<string, { owner: string; lamports: string; data: string } | null>;
  rent: Record<string, string>;
  api: Record<string, { status: number; body: unknown }>;
};

/** Accounts may be overridden per test (address -> base64 data, or null = missing). */
export function fakeRpc(over: Record<string, { owner: string; lamports: string; data: string } | null> = {}): EmbrRpc {
  const acc = { ...FX.accounts, ...over };
  const info = (a: string) => {
    const v = acc[a];
    if (!v) return null;
    return { owner: v.owner, lamports: BigInt(v.lamports), data: [v.data, "base64"], executable: false, rentEpoch: 0n, space: BigInt(Buffer.from(v.data, "base64").length) };
  };
  const r = <T>(v: T) => ({ send: async () => v });
  return {
    getMultipleAccounts: (as: string[]) => r({ context: { slot: BigInt(FX.slot) }, value: as.map((a) => info(String(a))) }),
    getAccountInfo: (a: string) => r({ context: { slot: BigInt(FX.slot) }, value: info(String(a)) }),
    getMinimumBalanceForRentExemption: (n: bigint) => r(BigInt(FX.rent[String(n)] ?? "2039280")),
    getSlot: () => r(BigInt(FX.slot)),
  } as unknown as EmbrRpc;
}

export function fakeFetch(over: Record<string, { status: number; body: unknown }> = {}) {
  const table = { ...FX.api, ...over };
  return (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}${init?.body ? ` ${String(init.body)}` : ""}`;
    const hit = table[key];
    if (!hit) return new Response(JSON.stringify({ error: "NotFound", message: `not recorded: ${key}` }), { status: 404 });
    return new Response(JSON.stringify(hit.body), { status: hit.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

export class CapturingExecutor implements TradeExecutor {
  calls: (ExecTrade | ExecApproval)[] = [];
  constructor(private fail?: Error) {}
  async send(x: ExecTrade | ExecApproval) {
    this.calls.push(x);
    if (this.fail) throw this.fail;
    return { signature: `sig-${this.calls.length}` };
  }
}

export function ctxOf(o: Partial<ToolContext> & { rpcOver?: Parameters<typeof fakeRpc>[0]; apiOver?: Parameters<typeof fakeFetch>[0] } = {}): ToolContext {
  return {
    api: createApi({ baseUrl: "https://api.test", fetch: fakeFetch(o.apiOver) }),
    rpc: fakeRpc(o.rpcOver),
    owner: FX.owner,
    agent: FX.agent,
    webBase: "https://embr.s0nderlabs.com",
    now: () => FX.now,
    slippageBps: 100,
    approvalTtlSecs: 86_400,
    ...o,
  };
}
