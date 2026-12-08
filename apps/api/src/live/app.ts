// Live HTTP API: every route of docs/CONTRACT.md section 5 from chain + files, the SSE relay,
// the faucet, /health and /status. Same paths and shapes as the mock (apps/api/src/mock/app.ts).
import { stat as fsStat, readFile } from "node:fs/promises";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { SSE_KEEPALIVE_SECS } from "@embr/client/src/constants";
import type { ErrorCode, GpuId, Side, SseEvent } from "@embr/client/src/types";
import { filterNews, getComputeChain, loadLabs, loadLearnUpdated, loadNews, loadWhoRunsOnWhat } from "@embr/learn";
import { latestFix } from "./chain";
import type { EvidenceCache } from "./evidence";
import type { Faucet } from "./faucet";
import { isAddress } from "./faucet";
import { visible } from "./ingest";
import { CLASSIC_RENT, exitPreview, intentPreview, type RentTable, tradePreview } from "@embr/client/src/previews";
import { getIntentSize, getPositionSize } from "@embr/client/src/generated";
import { ata } from "@embr/client/src/pda";
import { checkPreview } from "./validate";
export { checkPreview };
import type { Relay } from "./relay";
import type { LiveState, StoredEvent } from "./state";
import * as V from "./views";

export interface LiveAppDeps {
  st: LiveState;
  relay: Relay;
  faucet: Faucet | null;
  evidence: EvidenceCache;
  view: V.ViewOptions;
  keepaliveSecs?: number;
  keeperHeartbeatPath?: string | null;
  readerStatePath?: string | null;
  /** POST /v1/agent/pair proxy to the agent server (src/live/agentpair.ts); absent = 503. */
  agentPair?: ((body: unknown, ip: string) => Promise<{ status: 200 | 400 | 401 | 429 | 503; body: Record<string, unknown> }>) | null;
  /** Owner balances (tUSD + series mints) and SOL; injectable for tests. */
  balances?: (owner: string) => Promise<{ tokens: Map<string, bigint>; lamports: bigint }>;
}

const err = (error: ErrorCode, message?: string) => (message ? { error, message } : { error });

/** CORS: embr.s0nderlabs.com and its subdomains, any *.workers.dev preview, localhost. */
export function allowedOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return null;
  }
  const h = u.hostname;
  if ((h === "localhost" || h === "127.0.0.1") && (u.protocol === "http:" || u.protocol === "https:")) return origin;
  if (u.protocol !== "https:") return null;
  if (h === "embr.s0nderlabs.com" || h.endsWith(".embr.s0nderlabs.com")) return origin;
  if (h.endsWith(".workers.dev")) return origin;
  return null;
}

/** Client IP behind Caddy: Caddy replaces X-Forwarded-For from untrusted clients with the real
 *  peer, so the last entry is the client. */
export function clientIp(h: (name: string) => string | undefined, fallback = "unknown"): string {
  const xff = h("x-forwarded-for");
  if (xff) return xff.split(",").map((x) => x.trim()).filter(Boolean).at(-1) ?? fallback;
  return h("x-real-ip") ?? fallback;
}

export function createLiveApp(d: LiveAppDeps) {
  const { st, relay, view } = d;
  const app = new Hono();
  const keepaliveMs = (d.keepaliveSecs ?? SSE_KEEPALIVE_SECS) * 1000;
  const now = () => st.now();

  app.use(
    "*",
    cors({
      origin: (origin) => allowedOrigin(origin) ?? "",
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["content-type", "last-event-id"],
      exposeHeaders: ["x-embr-origin"],
      maxAge: 600,
    }),
  );
  app.onError((e, c) => {
    console.error("[live] error", e);
    return c.json(err("Internal", "internal error"), 500);
  });
  app.notFound((c) => c.json(err("NotFound", `no route ${c.req.method} ${c.req.path}`), 404));

  const gpuOr404 = (id: string): GpuId | null => (st.gpuById.has(id as GpuId) ? (id as GpuId) : null);
  const sideOf = (v: string | undefined): Side | null => (v === "long" || v === "short" ? v : null);
  const intQ = (v: string | undefined): number | undefined => (v !== undefined && /^\d+$/.test(v) ? Number(v) : undefined);
  async function body<T>(c: { req: { json(): Promise<unknown> } }): Promise<T | null> {
    try {
      return (await c.req.json()) as T;
    } catch {
      return null;
    }
  }

  async function evidenceFor(gpu: GpuId) {
    const g = st.gpuById.get(gpu);
    const f = g ? latestFix(g) : null;
    if (!g || !f || f.status === "carried" || /^0+$/.test(f.evidenceHash)) return null;
    return d.evidence.get(V.evidenceUrlFor(st, view, g, f.day, f.evidenceHash), f.evidenceHash);
  }

  async function readerLive(gpu: GpuId): Promise<V.ReaderLive | null> {
    if (!d.readerStatePath) return null;
    try {
      const j = JSON.parse(await readFile(d.readerStatePath, "utf8")) as Record<string, unknown> & { day?: unknown };
      // the reader rewrites the file at the UTC day boundary; a file from another day (stale
      // daemon, failed passes) is not today's value, so serve no live value rather than a wrong one
      if (j.day !== new Date(now() * 1000).toISOString().slice(0, 10)) return null;
      const r = j[gpu] as { provisional?: string | null; readsSoFar?: number } | undefined;
      return r ? { provisional: r.provisional ?? null, readsSoFar: r.readsSoFar ?? 0 } : null;
    } catch {
      return null;
    }
  }

  async function keeperHeartbeat(): Promise<number | null> {
    if (!d.keeperHeartbeatPath) return null;
    try {
      const text = await readFile(d.keeperHeartbeatPath, "utf8");
      const j = JSON.parse(text) as { ts?: number };
      if (typeof j.ts === "number") return j.ts;
    } catch {
      /* fall back to mtime */
    }
    try {
      return Math.floor((await fsStat(d.keeperHeartbeatPath)).mtimeMs / 1000);
    } catch {
      return null;
    }
  }

  async function balances(owner: string) {
    if (d.balances) return d.balances(owner);
    const rpc = st.rpc!;
    const [tokens, lamports] = await Promise.all([rpc.getTokenBalances(owner), rpc.getBalance(owner)]);
    return { tokens, lamports };
  }

  /** The cluster's rent-exempt minimums (devnet is cheaper than the classic formula), read once an
   *  hour and kept on st.rent for every preview; after an RPC failure the classic table is used and
   *  the read is not retried for a minute, so an outage never slows previews down. One read in
   *  flight at a time. */
  let rentAt = 0;
  let rentRead: Promise<RentTable> | null = null;
  async function rentTable(): Promise<RentTable> {
    if (Date.now() - rentAt < (st.rent ? 3_600_000 : 60_000)) return st.rent ?? CLASSIC_RENT;
    const rpc = st.rpc;
    if (!rpc) return CLASSIC_RENT;
    rentRead ??= (async () => {
      try {
        const [a, p, i] = await Promise.all([165, getPositionSize(), getIntentSize()].map((n) => rpc.call<number>("getMinimumBalanceForRentExemption", [n], { noFallback: true })));
        st.rent = { ata: BigInt(a!), position: BigInt(p!), intent: BigInt(i!) };
      } catch {
        // keep the last good table (or the classic one) and wait a minute before asking again
      }
      rentAt = Date.now();
      rentRead = null;
      return st.rent ?? CLASSIC_RENT;
    })();
    return rentRead;
  }

  /** Which of the series' associated token accounts the wallet still lacks: one getMultipleAccounts
   *  on the two exact ATA addresses (unknown owner or RPC error: both missing, an upper bound). */
  async function missingAtas(owner: string | undefined, se: { longMint: string; shortMint: string }) {
    if (!owner || !st.rpc) return { long: true, short: true };
    try {
      const [l, s] = await st.rpc.getMultipleAccounts([ata(owner, se.longMint), ata(owner, se.shortMint)]);
      return { long: !l, short: !s };
    } catch {
      return { long: true, short: true };
    }
  }

  /** Preview extras for one request: rent table and the owner's ATAs, fetched in parallel. */
  async function previewExtra(owner: string | undefined, se: { longMint: string; shortMint: string }) {
    const [rent, missing] = await Promise.all([rentTable(), missingAtas(owner, se)]);
    return { rent, missingAtas: missing };
  }

  // ---- ops
  const probe: { at: number; slot: number | null; ok: boolean; latencyMs: number | null } = { at: 0, slot: null, ok: false, latencyMs: null };
  app.get("/health", async (c) => {
    const t = now();
    // one RPC probe per 5 s at most, however often /health is polled
    if (Date.now() - probe.at > 5_000) {
      probe.at = Date.now();
      try {
        const t0 = Date.now();
        probe.slot = (await st.rpc?.getSlot()) ?? null;
        probe.latencyMs = Date.now() - t0;
        probe.ok = probe.slot !== null;
      } catch {
        probe.ok = false;
      }
    }
    const { slot, ok: rpcOk, latencyMs } = probe;
    const lastFix: Record<string, unknown> = {};
    for (const g of st.snap.gpus) {
      const f = latestFix(g);
      lastFix[g.id] = f ? { day: f.day, date: new Date(f.day * 86_400_000).toISOString().slice(0, 10), value: f.value.toString(), writer: f.writer, status: f.status, postedTs: f.postedTs, ageSecs: t - f.postedTs } : null;
    }
    const hb = await keeperHeartbeat();
    const lamports = d.faucet ? await d.faucet.operatorLamports() : null;
    const initialized = !!st.snap.config;
    return c.json({
      ok: rpcOk && st.lastRefreshError === null,
      mock: false,
      now: t,
      rpc: { ok: rpcOk, slot, latencyMs, requests: st.rpc?.requests ?? 0, fallbackRequests: st.rpc?.fallbackRequests ?? 0 },
      chain: { initialized, programId: st.programId, gpus: st.snap.gpus.length, series: st.snap.series.length, positions: st.snap.positions.length, lastRefreshTs: st.lastRefreshTs, lastRefreshError: st.lastRefreshError },
      lastFix,
      keeper: { heartbeatTs: hb, ageSecs: hb ? t - hb : null },
      faucet: d.faucet
        ? { operator: d.faucet.operator, enabled: !!d.faucet.operator && initialized && !!st.snap.config?.faucetOperators.includes(d.faucet.operator ?? ""), lamports: lamports?.toString() ?? null, sol: lamports !== null ? Number(lamports) / 1e9 : null, error: d.faucet.loadError, drips: d.faucet.drips }
        : { operator: null, enabled: false, lamports: null, sol: null, error: "faucet disabled" },
      sse: { clients: relay.subscribers.size, ring: relay.ring.length, wsConnected: relay.wsConnected, wsConnects: relay.wsConnects, txProcessed: relay.txProcessed, txErrors: relay.txErrors },
    });
  });
  app.get("/status", (c) => c.json(V.statusView(st, relay.subscribers.size, now())));

  app.get("/v1/config", (c) => c.json(V.configView(st, view, now())));

  app.post("/v1/faucet", async (c) => {
    const b = await body<{ wallet?: unknown; turnstileToken?: unknown }>(c);
    if (!b || typeof b !== "object") return c.json(err("BadRequest", "body must be {wallet}"), 400);
    if (!d.faucet) return c.json(err("Internal", "faucet disabled on this server"), 503);
    const r = await d.faucet.drip(b, clientIp((n) => c.req.header(n)));
    return c.json(r.body, r.status);
  });

  app.get("/v1/holdings", async (c) => {
    const owner = c.req.query("owner");
    if (!owner || !isAddress(owner)) return c.json(err("BadRequest", "owner must be a base58 address"), 400);
    const b = await balances(owner);
    return c.json(V.holdingsView(st, owner, b.tokens, b.lamports, now()));
  });

  // ---- index
  app.get("/v1/index/:gpu/today", async (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    if (!g) return c.json(err("NotFound", "unknown gpu"), 404);
    const [ev, live] = await Promise.all([evidenceFor(g), readerLive(g)]);
    const r = V.indexToday(st, view, g, now(), ev, live);
    return r ? c.json(r) : c.json(err("NotFound", "no fix posted yet for this gpu"), 404);
  });
  app.get("/v1/index/:gpu/history", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    if (!g) return c.json(err("NotFound", "unknown gpu"), 404);
    return c.json(V.indexHistory(st, g, intQ(c.req.query("from")), intQ(c.req.query("to")), (h) => d.evidence.peek(h)));
  });
  app.get("/v1/explain/:gpu", async (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    if (!g) return c.json(err("NotFound", "unknown gpu"), 404);
    const r = V.explainView(st, g, await evidenceFor(g));
    return r ? c.json(r) : c.json(err("NotFound", "no fix posted yet for this gpu"), 404);
  });
  app.get("/v1/method/:gpu", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    const r = g ? V.methodView(st, g) : null;
    return r ? c.json(r) : c.json(err("NotFound", "unknown gpu"), 404);
  });
  app.get("/v1/evidence/demo/:series/:day", (c) => c.redirect(`${view.evidenceBase}/demo/${c.req.param("series")}/${c.req.param("day")}.json`, 302));
  app.get("/v1/evidence/:gpu/:date", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    const date = c.req.param("date");
    if (!g || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return c.json(err("NotFound", "unknown gpu or bad date"), 404);
    return c.redirect(`${view.evidenceBase}/${date}/${g}.json`, 302);
  });

  // ---- series and markets
  app.get("/v1/series", (c) => c.json(V.seriesList(st, now(), c.req.query("gpu") || undefined)));
  app.get("/v1/series/:address", (c) => {
    const r = V.seriesDetail(st, c.req.param("address"), now());
    return r ? c.json(r) : c.json(err("NotFound", "unknown series"), 404);
  });
  app.get("/v1/quotes/:series", (c) => {
    const r = V.quotesView(st, c.req.param("series"), now());
    return r ? c.json(r) : c.json(err("NotFound", "unknown series"), 404);
  });
  app.get("/v1/book/:series", (c) => {
    const side = sideOf(c.req.query("side") ?? "long");
    if (!side) return c.json(err("BadRequest", "side must be long or short"), 400);
    const r = V.bookView(st, c.req.param("series"), side, now());
    return r ? c.json(r) : c.json(err("NotFound", "unknown series"), 404);
  });
  app.get("/v1/trades/:series", (c) => {
    const sq = c.req.query("side");
    const side = sq ? sideOf(sq) : undefined;
    if (side === null) return c.json(err("BadRequest", "side must be long or short"), 400);
    const r = V.tradesView(st, c.req.param("series"), side, intQ(c.req.query("limit")) ?? 50);
    return r ? c.json(r) : c.json(err("NotFound", "unknown series"), 404);
  });

  // ---- wallet views
  app.get("/v1/positions", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(V.positionsOf(st, owner, now())) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/orders", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(V.ordersOf(st, owner, now())) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/intents", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(V.intentsOf(st, owner, now())) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/activity", (c) => c.json(V.activityView(st, c.req.query("wallet") || undefined, intQ(c.req.query("limit")) ?? 50)));
  app.get("/v1/stats", (c) => c.json(V.statsView(st, view, now())));

  // ---- learn
  app.get("/v1/learn/who-runs-on-what", async (c) => c.json(await loadWhoRunsOnWhat()));
  app.get("/v1/learn/labs", async (c) => c.json(await loadLabs()));
  app.get("/v1/learn/updated", async (c) => c.json(await loadLearnUpdated()));
  app.get("/v1/news", async (c) => c.json(filterNews(await loadNews(), c.req.query("gpu") || undefined)));
  app.get("/v1/phoenix/compute-chain", async (c) => {
    // body = the CONTRACT shape; where it came from (live | cache | stale | fixture) rides a header
    const r = await getComputeChain();
    c.header("x-embr-origin", r.origin);
    return c.json(r.data);
  });
  // the forecast card is not live on devnet (last in, first cut): an empty list, never fake odds
  app.get("/v1/forecasts", (c) => c.json([]));

  // ---- agent
  app.post("/v1/agent/pair", async (c) => {
    // {owner, ts, signature}: the owner's wallet signature over the pairing message (CONTRACT 8)
    const b = await body<unknown>(c);
    if (b === null) return c.json(err("BadRequest", "body must be JSON {owner, ts, signature}"), 400);
    if (!d.agentPair) return c.json(err("Internal", "agent pairing is not live yet"), 503);
    const r = await d.agentPair(b, clientIp((n) => c.req.header(n)));
    return c.json(r.body, r.status);
  });
  app.get("/v1/agent/allowances", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(V.allowancesOf(st, view, owner, now())) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/agent/approvals/:id", (c) => {
    const r = V.approvalView(st, c.req.param("id"), now());
    return r ? c.json(r) : c.json(err("NotFound", "unknown approval"), 404);
  });

  // ---- previews
  app.post("/v1/preview", async (c) => {
    const raw = await body<unknown>(c);
    if (raw === null) return c.json(err("BadRequest", "JSON body required"), 400);
    const chk = checkPreview(raw);
    if (!chk.ok) return c.json(err("BadRequest", chk.message), 400);
    const req = chk.req;
    const t = now();
    switch (req.kind) {
      case "trade": {
        const se = st.seriesByAddr.get(req.series);
        if (!se) return c.json(err("NotFound", "unknown series"), 404);
        // optional limit: maxPrice on buys, minPrice on sells (checkPreview refuses the wrong one)
        const limit = req.action === "buy" ? req.maxPrice : req.minPrice;
        const ctx = V.tradeContext(st, se, t, undefined, await previewExtra(req.owner, se));
        return c.json(tradePreview(ctx, { side: req.side, action: req.action, q: BigInt(req.q), daily: req.daily ?? false, limit: limit === undefined ? undefined : BigInt(limit) }));
      }
      case "exit": {
        const p = st.snap.positions.find((x) => x.address === req.position);
        if (!p) return c.json(err("NotFound", "unknown position"), 404);
        const se = st.seriesByAddr.get(p.series);
        if (!se) return c.json(err("NotFound", "unknown series"), 404);
        // tUSD balance when the RPC answers; unknown (no InsufficientFunds claim) when it does not
        let usd: bigint | undefined;
        if (st.snap.config) {
          try {
            const b = await balances(p.owner);
            usd = b.tokens.get(st.snap.config.usdMint) ?? 0n;
          } catch {
            usd = undefined;
          }
        }
        const ctx = V.tradeContext(st, se, t, usd === undefined ? undefined : { usd }, await previewExtra(p.owner, se));
        return c.json(exitPreview(ctx, { side: p.side, q: p.q, paid: p.paid, closed: p.closed }));
      }
      case "intent": {
        const se = st.seriesByAddr.get(req.series);
        if (!se) return c.json(err("NotFound", "unknown series"), 404);
        const ictx = V.tradeContext(st, se, t, undefined, await previewExtra(req.owner, se));
        return c.json(intentPreview(ictx, { side: req.side, q: BigInt(req.q), maxPrice: BigInt(req.maxPrice), expiry: req.expiry }));
      }
      case "forecast":
        return c.json(err("NotFound", "no forecast is live"), 404);
    }
  });

  // ---- SSE
  app.get("/v1/stream", (c) => {
    const wallet = c.req.query("wallet") || undefined;
    const since = c.req.header("last-event-id") || c.req.query("since") || undefined;
    return streamSSE(c, async (stream) => {
      const queue: StoredEvent[] = [];
      let wake: (() => void) | null = null;
      const sub = {
        wallet,
        send(e: StoredEvent) {
          queue.push(e);
          wake?.();
        },
      };
      if (since) {
        const missed = relay.replay(since);
        if (missed === null) {
          const tail = relay.ring[relay.ring.length - 1];
          const ev = { type: "resync", ts: now(), slot: tail?.ev.slot ?? st.slot, signature: null, reason: "since is older than the server's event ring; refetch state" };
          queue.push({ id: tail?.id ?? `${st.slot}:-:0`, ev });
        } else {
          for (const e of missed) if (visible(e.ev as SseEvent, wallet)) queue.push(e);
        }
      }
      relay.subscribers.add(sub);
      let open = true;
      stream.onAbort(() => {
        open = false;
        relay.subscribers.delete(sub);
        wake?.();
      });
      await stream.write(`retry: 3000\n: embr live stream${wallet ? ` for ${wallet}` : ""}\n\n`);
      try {
        while (open) {
          while (queue.length && open) {
            const e = queue.shift()!;
            await stream.writeSSE({ id: e.id, data: JSON.stringify(e.ev) });
          }
          if (!open) break;
          const timedOut = await new Promise<boolean>((resolve) => {
            const t = setTimeout(() => {
              wake = null;
              resolve(true);
            }, keepaliveMs);
            wake = () => {
              clearTimeout(t);
              wake = null;
              resolve(false);
            };
          });
          if (timedOut && open) await stream.write(": ping\n\n");
        }
      } finally {
        relay.subscribers.delete(sub);
      }
    });
  });

  return app;
}
