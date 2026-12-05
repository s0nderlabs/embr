// `bun run --cwd apps/api dev:mock`: the mock API on http://localhost:8787.
// Env: PORT (8787), MOCK_TICK_MS (30000; 0 = no scripted days, use POST /v1/mock/tick),
//      MOCK_FROZEN=1 (clock fixed at the fixture instant, no scripted days, GET responses equal
//      the fixture files until something is POSTed),
//      MOCK_EMPTY_WALLETS=1 (unknown wallets start empty instead of seeded like the fixture wallet).
import { DEMO_DAY_SECS } from "@embr/client/src/constants";
import { createMockApp } from "./app";
import { FIXTURE_NOW, FIXTURE_OWNER, MockEngine } from "./engine";

export interface MockServerOptions {
  port?: number;
  tickMs?: number;
  frozen?: boolean;
  emptyWallets?: boolean;
  keepaliveSecs?: number;
  quiet?: boolean;
}

export function startMockServer(o: MockServerOptions = {}) {
  // a frozen clock never ticks on its own: the fixtures are a single instant
  const tickMs = o.frozen ? 0 : (o.tickMs ?? 30_000);
  const engine = new MockEngine({
    ...(o.frozen ? { frozenNow: FIXTURE_NOW } : {}),
    // manual mode (tickMs 0): no scripted tick is coming, so countdowns use the real demo day length
    tickSecs: tickMs > 0 ? Math.max(1, Math.round(tickMs / 1000)) : DEMO_DAY_SECS,
    emptyWallets: o.emptyWallets ?? false,
  });
  const app = createMockApp(engine, o.keepaliveSecs !== undefined ? { keepaliveSecs: o.keepaliveSecs } : {});
  const server = Bun.serve({ port: o.port ?? 8787, fetch: app.fetch, idleTimeout: 120 });
  const timer = tickMs > 0 ? setInterval(() => engine.tick(), tickMs) : undefined;
  if (!o.quiet) {
    console.log(`[embr mock] http://localhost:${server.port}  (demo day every ${tickMs > 0 ? `${tickMs / 1000}s` : "manual tick"}${o.frozen ? ", frozen clock" : ""})`);
    console.log(`[embr mock] fixture wallet: ${FIXTURE_OWNER}`);
  }
  return {
    server,
    engine,
    url: `http://localhost:${server.port}`,
    stop() {
      if (timer) clearInterval(timer);
      server.stop(true);
    },
  };
}

if (import.meta.main) {
  startMockServer({
    port: Number(process.env.PORT ?? 8787),
    tickMs: Number(process.env.MOCK_TICK_MS ?? 30_000),
    frozen: process.env.MOCK_FROZEN === "1",
    emptyWallets: process.env.MOCK_EMPTY_WALLETS === "1",
  });
}
