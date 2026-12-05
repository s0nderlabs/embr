// Record the devnet accounts and embr API answers the agent tools read, for the unit tests
// (test/fixtures/devnet.json). Public data only: account bytes, API JSON, no keys.
//
//   bun apps/agent/scripts/record-fixtures.ts --owner <owner> --agent <agent> [--approval <id>] [--series <addr>]
import { createApi } from "@embr/client/src/api";
import { createEmbrRpc } from "@embr/client/src/config";
import { decodeSeries, fetchRawMany } from "@embr/client/src/decode";
import { getIntentSize, getPositionSize } from "@embr/client/src/generated";
import { allowancePda, ata, configPda } from "@embr/client/src/pda";
import { writeFileSync } from "node:fs";
import { loadEnv } from "../src/env";

const argv = process.argv.slice(2);
const opt = (k: string, d?: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const owner = opt("owner")!;
const agent = opt("agent")!;
const approval = opt("approval");
const seriesAddr = opt("series", "GaHhsGg4umnDJqAonKMrPTwLZswtKeRh7X8EgxMhFQae")!;
if (!owner || !agent) throw new Error("--owner and --agent are required");

const env = loadEnv();
const rpc = createEmbrRpc({ rpcUrl: env.rpcUrl, fallbackRpcUrl: env.rpcFallbackUrl });
const apiBase = "https://api.embr.s0nderlabs.com";

const slot = await rpc.getSlot({ commitment: "confirmed" }).send();
const now = Math.floor(Date.now() / 1000);
const [seriesRaw] = await fetchRawMany(rpc, [seriesAddr]);
const se = decodeSeries(seriesRaw!.data);
const [cfgRaw] = await fetchRawMany(rpc, [configPda().address]);
const usdMint = "7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC";
const addrs = [
  configPda().address, seriesAddr, se.gpuIndex, se.longMarket, se.shortMarket, se.vault, se.longMint, se.shortMint,
  ata(owner, se.longMint), ata(owner, se.shortMint), ata(owner, usdMint), allowancePda(owner, agent).address,
  ...(approval ? [approval] : []),
];
const raws = await fetchRawMany(rpc, addrs);
const accounts: Record<string, { owner: string; lamports: string; data: string } | null> = {};
raws.forEach((r, i) => {
  accounts[addrs[i]!] = r ? { owner: r.owner, lamports: r.lamports.toString(), data: Buffer.from(r.data).toString("base64") } : null;
});
void cfgRaw;
const rent: Record<string, string> = {};
for (const n of [165, getPositionSize(), getIntentSize()]) rent[n] = (await rpc.getMinimumBalanceForRentExemption(BigInt(n)).send()).toString();

// API answers, keyed by "METHOD path" exactly as createApi requests them
const api: Record<string, { status: number; body: unknown }> = {};
const rec = async (method: "GET" | "POST", path: string, body?: unknown) => {
  const r = await fetch(apiBase + path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  api[`${method} ${path}${body ? ` ${JSON.stringify(body)}` : ""}`] = { status: r.status, body: await r.json() };
};
for (const g of ["dH100", "H100"]) {
  await rec("GET", `/v1/index/${g}/today`);
  await rec("GET", `/v1/index/${g}/history`);
  await rec("GET", `/v1/series?gpu=${g}`);
}
for (const side of ["long", "short"]) {
  await rec("GET", `/v1/book/${seriesAddr}?side=${side}`);
  await rec("POST", "/v1/preview", { kind: "trade", series: seriesAddr, side, action: "buy", q: "1000000", daily: true });
}
await rec("GET", `/v1/positions?owner=${owner}`);
await rec("GET", `/v1/holdings?owner=${owner}`);
await rec("GET", `/v1/agent/allowances?owner=${owner}`);

const out = { recordedAt: new Date(now * 1000).toISOString(), now, slot: slot.toString(), owner, agent, approval: approval ?? null, series: seriesAddr, accounts, rent, api };
const path = new URL("../test/fixtures/devnet.json", import.meta.url).pathname;
writeFileSync(path, JSON.stringify(out, null, 1));
console.log(`recorded ${Object.keys(accounts).length} accounts (${Object.values(accounts).filter(Boolean).length} present), ${Object.keys(api).length} API answers at slot ${slot} -> ${path}`);
