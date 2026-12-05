// embr agent server: the hosted MCP door for AI assistants (one connector URL per pairing).
//   bun run apps/agent/src/main.ts
// Config: src/env.ts (EMBR_AGENT_*, EMBR_API_URL, EMBR_RPC_URL, ...). Keys are never printed.
import { createApi } from "@embr/client/src/api";
import { createEmbrRpc } from "@embr/client/src/config";
import { fetchRawMany } from "@embr/client/src/decode";
import { allowancePda } from "@embr/client/src/pda";
import { existsSync } from "node:fs";
import { loadEnv, scrub } from "./env";
import { liveExecutor } from "./executor";
import { createHandler, MIN_PAIR_SECRET_LEN } from "./http";
import { loadAgentSigner, loadKeyFile } from "./keys";
import { PairingStore } from "./pairings";
import type { ToolContext } from "./tools";

const env = loadEnv();
const log = (s: string) => console.log(`[agent] ${new Date().toISOString()} ${scrub(s)}`);
// Fail closed before touching keys or the network: no pair secret, no server.
if (!env.pairSecret || env.pairSecret.length < MIN_PAIR_SECRET_LEN) {
  console.error(`[agent] EMBR_AGENT_PAIR_SECRET is required (at least ${MIN_PAIR_SECRET_LEN} characters); refusing to start`);
  process.exit(1);
}
const rpc = createEmbrRpc({ rpcUrl: env.rpcUrl, fallbackRpcUrl: env.rpcFallbackUrl });
const api = createApi({ baseUrl: env.apiUrl });

const gas = existsSync(env.gasKeyPath) ? await loadKeyFile(env.gasKeyPath) : null;
if (!gas) log(`no gas key at ${env.gasKeyPath}: trade() is switched off (read tools still work)`);

const store = new PairingStore({
  stateDir: env.stateDir,
  keysDir: env.agentKeysDir,
  mcpPublicUrl: env.mcpPublicUrl,
  maxPerOwner: env.maxPairingsPerOwner,
  maxPerHour: env.maxPairingsPerHour,
  isFunded: async (owner, agents) => (await fetchRawMany(rpc, agents.map((a) => allowancePda(owner, a).address))).map((x) => !!x),
});

const executor = gas ? liveExecutor({ rpc, gas, agentSigner: (o, a) => loadAgentSigner(env.agentKeysDir, o, a) }) : undefined;

const contextFor = (p: { owner: string; agent: string }): ToolContext => ({
  api,
  rpc,
  owner: p.owner,
  agent: p.agent,
  webBase: env.webBase,
  now: () => Math.floor(Date.now() / 1000),
  slippageBps: env.slippageBps,
  approvalTtlSecs: env.approvalTtlSecs,
  executor,
});

const handler = createHandler({ store, contextFor, pairSecret: env.pairSecret, gasAddress: gas?.address, log });
const server = Bun.serve({
  hostname: env.host,
  port: env.port,
  idleTimeout: 120,
  fetch: (req, srv) => handler(req, (r) => srv.requestIP(r)?.address ?? null),
});
log(`listening on http://${env.host}:${server.port} (api ${env.apiUrl}, pairings ${store.size()}, gas ${gas?.address ?? "none"}, pairing on: secret + loopback + owner signature)`);

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { server.stop(); process.exit(0); });
