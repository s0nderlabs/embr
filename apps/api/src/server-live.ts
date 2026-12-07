// `bun run --cwd apps/api start:live`: the live API (devnet) on PORT (8787), behind Caddy on
// api.embr.s0nderlabs.com. Settings: apps/api/src/live/env.ts (EMBR_* env vars, see
// ops/deploy/env/embr-api.env.template). Never logs a key: RPC URLs are printed as host only.
import { createAgentPair } from "./live/agentpair";
import { createLiveApp } from "./live/app";
import { loadEnv, redactUrl } from "./live/env";
import { EvidenceCache } from "./live/evidence";
import { Faucet } from "./live/faucet";
import { Relay } from "./live/relay";
import { Rpc } from "./live/rpc";
import { LiveState, loadSeeds } from "./live/state";

export async function startLiveServer() {
  const env = loadEnv();
  const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
  const rpc = new Rpc({ url: env.rpcUrl, fallbackUrl: env.rpcFallbackUrl, commitment: "confirmed" });
  const st = new LiveState({ programId: env.programId, rpc, stateDir: env.stateDir, seeds: loadSeeds(env.seedDir) });
  const restored = st.load();
  const relay = new Relay(st, { wsUrl: env.noWs ? null : env.rpcWsUrl, webBase: env.webBase, ourAddresses: env.ourAddresses, log });
  const faucet = new Faucet(st, rpc, { keyPath: env.faucetKeyPath, perIpPerHour: env.faucetPerIpPerHour, globalPerHour: env.faucetGlobalPerHour, turnstileSecret: env.turnstileSecret });
  await faucet.init();
  log(`[live] rpc ${redactUrl(env.rpcUrl)} (fallback ${redactUrl(env.rpcFallbackUrl)}), program ${env.programId}, state ${restored ? "restored" : "fresh"}`);
  log(`[live] faucet operator ${faucet.operator ?? `none (${faucet.loadError})`}, turnstile ${env.turnstileSecret ? "on" : "off"}`);
  log(`[live] agent pairing ${env.agentPairSecret ? `on (proxy to ${env.agentUrl})` : "OFF (EMBR_AGENT_PAIR_SECRET unset: POST /v1/agent/pair answers 503)"}`);

  await st.refresh();
  log(`[live] chain: config ${st.snap.config ? "found" : "NOT initialized"}, ${st.snap.gpus.length} gpus, ${st.snap.series.length} series, ${st.snap.positions.length} positions${st.lastRefreshError ? `, refresh error: ${st.lastRefreshError}` : ""}`);

  const app = createLiveApp({
    st,
    relay,
    faucet,
    evidence: new EvidenceCache(),
    view: {
      evidenceBase: env.evidenceBase,
      publicRpcHttp: env.publicRpcHttp,
      publicRpcWs: env.publicRpcWs,
      publicRpcFallbackHttp: env.publicRpcFallbackHttp,
      publicRpcFallbackWs: env.publicRpcFallbackWs,
      privyAppId: env.privyAppId,
      turnstileSiteKey: env.turnstileSiteKey,
      mcpUrl: env.mcpUrl,
      webBase: env.webBase,
      ourAddresses: env.ourAddresses,
    },
    keeperHeartbeatPath: env.keeperHeartbeatPath,
    readerStatePath: env.readerStatePath,
    agentPair: createAgentPair({ url: env.agentUrl, secret: env.agentPairSecret, perIpPerHour: env.agentPairPerIpPerHour }),
  });
  const server = Bun.serve({ port: env.port, hostname: "127.0.0.1", fetch: app.fetch, idleTimeout: 120 });
  log(`[live] listening on http://127.0.0.1:${server.port}`);

  relay.start();
  void relay.backfill().catch((e) => log(`[live] backfill failed: ${(e as Error).message}`));

  const refreshTimer = setInterval(() => void st.refresh(), env.refreshMs);
  const saveTimer = setInterval(() => {
    try {
      st.save();
    } catch (e) {
      log(`[live] save failed: ${(e as Error).message}`);
    }
  }, 30_000);
  const shutdown = () => {
    clearInterval(refreshTimer);
    clearInterval(saveTimer);
    relay.stop();
    try {
      st.save();
    } catch {
      /* ignore */
    }
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  return { server, st, relay, app };
}

if (import.meta.main) {
  void startLiveServer();
}
