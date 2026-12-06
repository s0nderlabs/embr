// Mock HTTP API: every route in docs/CONTRACT.md served from the in-memory MockEngine, plus the
// SSE stream and the mock-only action routes. Same paths and shapes as the live API.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import type { ErrorCode, GpuId, MockAction, Side } from "@embr/client/src/types";
import { SSE_KEEPALIVE_SECS } from "@embr/client/src/constants";
import { loadLabs } from "@embr/learn";
import { checkPreview } from "../live/validate";
import { type MockEngine, type StreamEntry } from "./engine";

export interface MockAppOptions {
  /** Keepalive comment interval in seconds (default 15). */
  keepaliveSecs?: number;
}

const err = (error: ErrorCode, message?: string) => (message ? { error, message } : { error });

export function createMockApp(engine: MockEngine, opts: MockAppOptions = {}) {
  const app = new Hono();
  const keepaliveMs = (opts.keepaliveSecs ?? SSE_KEEPALIVE_SECS) * 1000;

  // The live API allows embr.s0nderlabs.com, *.pages.dev and localhost; the mock reflects any
  // origin so phones on the LAN and preview hosts work during UI development.
  app.use("*", cors({ origin: (origin) => origin || "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["content-type", "last-event-id"], maxAge: 600 }));

  app.onError((e, c) => {
    console.error("[mock] error", e);
    return c.json(err("Internal", String(e?.message ?? e)), 500);
  });
  app.notFound((c) => c.json(err("NotFound", `no route ${c.req.method} ${c.req.path}`), 404));

  const gpuOr404 = (id: string): GpuId | null => (engine.gpu(id) ? (id as GpuId) : null);
  const sideOf = (v: string | undefined): Side | null => (v === "long" || v === "short" ? v : null);
  const intQ = (v: string | undefined): number | undefined => (v !== undefined && /^\d+$/.test(v) ? Number(v) : undefined);
  async function body<T>(c: { req: { json(): Promise<unknown> } }): Promise<T | null> {
    try {
      return (await c.req.json()) as T;
    } catch {
      return null;
    }
  }

  app.get("/health", (c) => c.json({ ok: true, mock: true, now: engine.now() }));
  app.get("/status", (c) => c.json(engine.status()));

  app.get("/v1/config", (c) => c.json(engine.config()));

  app.post("/v1/faucet", async (c) => {
    const b = await body<{ wallet: string; turnstileToken?: string }>(c);
    if (!b?.wallet) return c.json(err("BadRequest", "body must be {wallet}"), 400);
    const r = engine.faucet(b);
    return c.json(r.body, r.status as 200 | 400 | 429);
  });

  app.get("/v1/holdings", (c) => {
    const owner = c.req.query("owner");
    if (!owner) return c.json(err("BadRequest", "owner is required"), 400);
    return c.json(engine.holdings(owner));
  });

  app.get("/v1/index/:gpu/today", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    return g ? c.json(engine.indexToday(g)) : c.json(err("NotFound", "unknown gpu"), 404);
  });
  app.get("/v1/index/:gpu/history", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    if (!g) return c.json(err("NotFound", "unknown gpu"), 404);
    return c.json(engine.indexHistory(g, intQ(c.req.query("from")), intQ(c.req.query("to"))));
  });
  app.get("/v1/explain/:gpu", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    return g ? c.json(engine.explain(g)) : c.json(err("NotFound", "unknown gpu"), 404);
  });
  app.get("/v1/method/:gpu", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    return g ? c.json(engine.method(g)) : c.json(err("NotFound", "unknown gpu"), 404);
  });

  // evidence: 302 to the files host (registered before the generic :gpu/:date route)
  app.get("/v1/evidence/demo/:series/:day", (c) => {
    const cfg = engine.config();
    return c.redirect(`${cfg.evidenceBase}/demo/${c.req.param("series")}/${c.req.param("day")}.json`, 302);
  });
  app.get("/v1/evidence/:gpu/:date", (c) => {
    const g = gpuOr404(c.req.param("gpu"));
    const date = c.req.param("date");
    if (!g || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return c.json(err("NotFound", "unknown gpu or bad date"), 404);
    return c.redirect(`${engine.config().evidenceBase}/${date}/${g}.json`, 302);
  });

  app.get("/v1/series", (c) => c.json(engine.seriesList(c.req.query("gpu") || undefined)));
  app.get("/v1/series/:address", (c) => {
    const d = engine.seriesDetail(c.req.param("address"));
    return d ? c.json(d) : c.json(err("NotFound", "unknown series"), 404);
  });
  app.get("/v1/quotes/:series", (c) => {
    const q = engine.quotes(c.req.param("series"));
    return q ? c.json(q) : c.json(err("NotFound", "unknown series"), 404);
  });
  app.get("/v1/book/:series", (c) => {
    const side = sideOf(c.req.query("side") ?? "long");
    if (!side) return c.json(err("BadRequest", "side must be long or short"), 400);
    const b = engine.book(c.req.param("series"), side);
    return b ? c.json(b) : c.json(err("NotFound", "unknown series"), 404);
  });
  app.get("/v1/trades/:series", (c) => {
    const sq = c.req.query("side");
    const side = sq ? sideOf(sq) : undefined;
    if (side === null) return c.json(err("BadRequest", "side must be long or short"), 400);
    const t = engine.trades(c.req.param("series"), side, intQ(c.req.query("limit")) ?? 50);
    return t ? c.json(t) : c.json(err("NotFound", "unknown series"), 404);
  });

  app.get("/v1/positions", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(engine.positionsOf(owner)) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/orders", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(engine.ordersOf(owner)) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/intents", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(engine.intentsOf(owner)) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/activity", (c) => c.json(engine.activity(c.req.query("wallet") || undefined, intQ(c.req.query("limit")) ?? 50)));
  app.get("/v1/stats", (c) => c.json(engine.stats()));

  app.get("/v1/learn/who-runs-on-what", (c) => c.json(engine.whoRunsOnWhat()));
  // lab facts: the real file, cut to the mock's own labs and order so the two routes agree
  app.get("/v1/learn/labs", async (c) => {
    const real = await loadLabs();
    const mine = engine.whoRunsOnWhat().labs.map((l) => l.lab);
    return c.json({ ...real, labs: mine.map((lab) => real.labs.find((l) => l.lab === lab)).filter(Boolean) });
  });
  // dates that describe the mock's own data
  app.get("/v1/learn/updated", async (c) => {
    const who = engine.whoRunsOnWhat();
    const news = engine.news();
    return c.json({ news: `${news[0]?.date ?? who.asOf}T00:00:00Z`, whoRunsOnWhat: who.asOf, labs: (await loadLabs()).asOf });
  });
  app.get("/v1/news", (c) => c.json(engine.news(c.req.query("gpu") || undefined)));
  app.get("/v1/phoenix/compute-chain", (c) => c.json(engine.computeChain()));
  app.get("/v1/forecasts", (c) => c.json(engine.forecastsList(c.req.query("gpu") || undefined)));

  app.post("/v1/agent/pair", async (c) => {
    // Same body as live: {owner, ts, signature}. The mock checks the shape and the 300 s window
    // only (no signature verification), so UI flows can be built without a wallet.
    const b = await body<{ owner: string; ts: number; signature: string }>(c);
    if (!b?.owner || typeof b.ts !== "number" || typeof b.signature !== "string" || !b.signature)
      return c.json(err("BadRequest", "body must be {owner, ts, signature}"), 400);
    if (Math.abs(Math.floor(Date.now() / 1000) - b.ts) > 300) return c.json(err("BadRequest", "ts is outside the 300 s window"), 400);
    return c.json(engine.agentPair(b.owner));
  });
  app.get("/v1/agent/allowances", (c) => {
    const owner = c.req.query("owner");
    return owner ? c.json(engine.allowancesOf(owner)) : c.json(err("BadRequest", "owner is required"), 400);
  });
  app.get("/v1/agent/approvals/:id", (c) => {
    const a = engine.approval(c.req.param("id"));
    return a ? c.json(a) : c.json(err("NotFound", "unknown approval"), 404);
  });

  app.post("/v1/preview", async (c) => {
    const raw = await body<unknown>(c);
    if (raw === null) return c.json(err("BadRequest", "JSON body required"), 400);
    // name the missing or bad field instead of surfacing a raw JS error (UI nit, Dec 5)
    const chk = checkPreview(raw);
    if (!chk.ok) return c.json(err("BadRequest", chk.message), 400);
    const r = engine.preview(chk.req);
    if ("error" in r && !("ok" in r)) return c.json(r, r.error === "NotFound" ? 404 : 400);
    return c.json(r);
  });

  // ---- mock-only
  app.post("/v1/mock/action", async (c) => {
    const b = await body<MockAction>(c);
    if (!b) return c.json(err("BadRequest", "JSON body required"), 400);
    const r = engine.action(b);
    if (!r.ok) return c.json(r, r.error === "NotFound" ? 404 : r.error === "BadRequest" ? 400 : 409);
    return c.json(r);
  });
  app.post("/v1/mock/tick", (c) => c.json({ ok: true as const, ...engine.tick() }));
  app.post("/v1/mock/reset", (c) => {
    engine.reset();
    return c.json({ ok: true as const });
  });

  // ---- SSE
  app.get("/v1/stream", (c) => {
    const wallet = c.req.query("wallet") || undefined;
    // Last-Event-ID wins: a browser EventSource reconnects to its original URL (stale ?since)
    // but sends the newest id it saw in the header.
    const since = c.req.header("last-event-id") || c.req.query("since") || undefined;
    return streamSSE(c, async (stream) => {
      const queue: StreamEntry[] = [];
      let wake: (() => void) | null = null;
      const sub = {
        wallet,
        send(e: StreamEntry) {
          queue.push(e);
          wake?.();
        },
      };
      // replay first (synchronously, so nothing can slip in between), then go live
      if (since) {
        const missed = engine.replay(since);
        if (missed === null) {
          const tail = engine.ring[engine.ring.length - 1];
          const ev = { type: "resync" as const, ts: engine.now(), slot: tail?.ev.slot ?? 0, signature: null, reason: "since is older than the server's event ring; refetch state" };
          queue.push({ id: tail?.id ?? "0:-:0", ev });
        } else {
          for (const e of missed) if (engine.visible(e.ev, wallet)) queue.push(e);
        }
      }
      engine.subscribers.add(sub);
      let open = true;
      stream.onAbort(() => {
        open = false;
        engine.subscribers.delete(sub);
        wake?.();
      });
      await stream.write(`retry: 3000\n: embr mock stream${wallet ? ` for ${wallet}` : ""}\n\n`);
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
        engine.subscribers.delete(sub);
      }
    });
  });

  return app;
}
