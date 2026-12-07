// Devnet proof of the agent door, end to end through MCP:
//   1. my_pocket (who is the agent of this connector)
//   2. the owner signs create_allowance for that agent if no pocket exists (budget, caps, end)
//   3. trade WITHIN the caps   -> agent_trade (needs the upgraded program; before it: NotImplemented)
//   4. trade ABOVE the cap     -> request_approval + approve link
//   5. my_pocket again (spent, trades today, pending approvals), list_positions
//   6. optional: --approve (owner signs approve_trade for the approval of step 4)
//              --revoke  (owner revokes the pocket: escrow refunded)
//
//   bun apps/agent/scripts/prove-trade.ts --mcp <connectorUrl> [--owner-key <path>] [--gpu dH100]
//       [--budget 20] [--cap 5] [--tpd 2] [--days 3] [--small 0.1] [--big 2] [--daily] [--approve] [--revoke]
// The owner key defaults to ~/.config/embr/keys/agent-owner-test.json. Nothing secret is printed.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { approveAgentTrade, createAgentAllowance, revokeAgentAllowance } from "@embr/client/src/actions";
import { createEmbrRpc } from "@embr/client/src/config";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadEnv } from "../src/env";
import { loadKeyFile } from "../src/keys";

const argv = process.argv.slice(2);
const opt = (k: string, d?: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const flag = (k: string) => argv.includes(`--${k}`);
const mcpUrl = opt("mcp");
if (!mcpUrl) throw new Error("--mcp <connector url> is required");
const ownerKey = opt("owner-key", join(homedir(), ".config/embr/keys/agent-owner-test.json"))!;
const gpu = opt("gpu", "dH100")!;
const dollars = (s: string) => BigInt(Math.round(Number(s) * 1e6));

const env = loadEnv();
const rpc = createEmbrRpc({ rpcUrl: env.rpcUrl, fallbackRpcUrl: env.rpcFallbackUrl });
const owner = await loadKeyFile(ownerKey);

const client = new Client({ name: "embr-prove-trade", version: "0.1.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)));
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = (r.content as { text?: string }[]).map((c) => c.text ?? "").join("");
  console.log(`\n=== ${name} ${JSON.stringify(args)}${r.isError ? " (isError)" : ""}\n${text}`);
  return JSON.parse(text) as Record<string, any>;
}

const p0 = await call("my_pocket");
if (p0.owner !== owner.address) throw new Error(`connector owner ${p0.owner} is not the owner key ${owner.address}`);
const agent = p0.agent as string;
if (!p0.pocket) {
  const endTs = Math.floor(Date.now() / 1000) + Number(opt("days", "3")) * 86_400;
  const r = await createAgentAllowance(
    { rpc, signer: owner },
    { agent, budget: dollars(opt("budget", "20")!), capPerTrade: dollars(opt("cap", "5")!), tradesPerDay: Number(opt("tpd", "2")), endTs },
  );
  console.log(`\ncreate_allowance ${r.signature} (allowance ${r.created})`);
  await call("my_pocket");
}

const m = await call("get_markets", { gpu });
// prefer a month already paying daily; an upcoming month is tradable too but pays from its first day
const tradable = (m.markets as any[]).filter((x) => x.tradable);
const series = (tradable.find((x) => x.status === "active") ?? tradable[0])?.series as string | undefined;
if (!series) throw new Error(`no tradable ${gpu} series`);
const daily = flag("daily");
const small = await call("trade", { series, side: "long", q: opt("small", "0.1"), daily });
const big = await call("trade", { series, side: "long", q: opt("big", "2"), daily });
await call("my_pocket");
await call("list_positions");
await client.close();

console.log("\n--- summary");
console.log(`within caps: ${small.ok ? (small.executed ? `executed ${small.signature}` : "not executed") : `refused ${small.error}: ${small.message}`}`);
console.log(`above cap:   ${big.ok ? (big.needs_approval ? `approval ${big.approval_id} (${big.signature})` : `executed ${big.signature}`) : `refused ${big.error}: ${big.message}`}`);

if (flag("approve") && big.ok && big.needs_approval) {
  const r = await approveAgentTrade({ rpc, signer: owner }, { approval: big.approval_id });
  console.log(`approve_trade ${r.signature}`);
}
if (flag("revoke")) {
  const r = await revokeAgentAllowance({ rpc, signer: owner }, { agent });
  console.log(`revoke_allowance ${r.signature}`);
}
process.exit(0);
