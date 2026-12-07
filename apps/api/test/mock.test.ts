// Boots the mock server and checks every route, the fixtures, the mock actions and the SSE stream.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApi, EmbrApiError } from "@embr/client/src/api";
import { subscribe, SseParser } from "@embr/client/src/sse";
import type { ActivityType, SseEvent, SseEventType } from "@embr/client/src/types";
import { usd, parseUsd, tokens, isoDate, monthLabel, countdown, perHour, sol, bps, parseTokens, floorTo } from "@embr/client/src/format";
import { daysFromCivil, firstDayOf, daysIn } from "@embr/client/src/math";
import { tokenSymbol, tokenName, explorerTx, realGpuOf } from "@embr/client/src/registry";
import { startMockServer } from "../src/mock/server";
import { FIXTURE_NOW, FIXTURE_OWNER, MockEngine } from "../src/mock/engine";

const FIX = resolve(import.meta.dir, "../../../packages/client/fixtures");
const fixture = (f: string) => JSON.parse(readFileSync(join(FIX, f), "utf8"));
const manifest = fixture("manifest.json") as { routes: { method: string; route: string; file: string }[] };

// ---------------------------------------------------------------------------
// 1. Frozen server: every GET route equals its fixture file byte for byte (as JSON).

describe("frozen mock = fixtures", () => {
  let srv: ReturnType<typeof startMockServer>;
  beforeAll(() => {
    srv = startMockServer({ port: 0, tickMs: 0, frozen: true, quiet: true });
  });
  afterAll(() => srv.stop());

  test("manifest covers every contract GET route", () => {
    const routes = manifest.routes.filter((r) => r.method === "GET").map((r) => r.route.split("?")[0]!.replace(/\/[1-9A-HJ-NP-Za-km-z]{32,44}(?=\/|$)/g, "/:addr").replace(/\/(H100|H200|B200|dH100)\//, "/:gpu/").replace(/\/(H100|H200|B200|dH100)$/, "/:gpu"));
    const need = [
      "/v1/config", "/v1/holdings", "/v1/index/:gpu/today", "/v1/index/:gpu/history", "/v1/explain/:gpu", "/v1/method/:gpu", "/v1/series", "/v1/series/:addr",
      "/v1/quotes/:addr", "/v1/book/:addr", "/v1/trades/:addr", "/v1/positions", "/v1/intents", "/v1/activity", "/v1/stats", "/v1/learn/who-runs-on-what",
      "/v1/news", "/v1/phoenix/compute-chain", "/v1/forecasts", "/v1/agent/allowances", "/v1/agent/approvals/:addr", "/health", "/status", "/v1/stream",
    ];
    for (const r of need) expect(routes).toContain(r);
  });

  test("every GET fixture matches the live mock response", async () => {
    const gets = manifest.routes.filter((r) => r.method === "GET" && !r.route.startsWith("/v1/stream"));
    expect(gets.length).toBeGreaterThan(50);
    for (const r of gets) {
      const res = await fetch(srv.url + r.route);
      expect(res.status, r.route).toBe(200);
      expect(await res.json(), r.route).toEqual(fixture(r.file));
    }
  });

  test("typed client reads (api.ts) match fixtures", async () => {
    const api = createApi({ baseUrl: srv.url });
    expect(await api.config()).toEqual(fixture("config.json"));
    expect(await api.holdings(FIXTURE_OWNER)).toEqual(fixture("holdings.json"));
    expect(await api.indexToday("H100")).toEqual(fixture("index/H100.today.json"));
    expect(await api.indexHistory("H200")).toEqual(fixture("index/H200.history.json"));
    expect(await api.series({ gpu: "H100" })).toEqual(fixture("series.H100.json"));
    expect(await api.positions(FIXTURE_OWNER)).toEqual(fixture("positions.json"));
    expect(await api.intents(FIXTURE_OWNER)).toEqual(fixture("intents.json"));
    expect(await api.forecasts()).toEqual(fixture("forecasts.json"));
    expect(await api.computeChain()).toEqual(fixture("phoenix/compute-chain.json"));
    const series = await api.series();
    const demo = series.find((x) => x.gpu === "dH100")!;
    expect(await api.book(demo.address, "short")).toEqual(fixture("book/dH100-2026-12.short.json"));
    expect(await api.trades(demo.address, { side: "long", limit: 20 })).toEqual(fixture("trades/dH100-2026-12.long.json"));
    const h100 = series.find((x) => x.gpu === "H100")!;
    expect(await api.preview({ kind: "trade", series: h100.address, side: "long", action: "buy", q: "100000000", daily: true })).toEqual(fixture("preview/trade.lockCost.json"));
    expect(await api.preview({ kind: "intent", series: h100.address, side: "long", q: "50000000", maxPrice: "4500000", expiry: FIXTURE_NOW + 21 * 86400 })).toEqual(fixture("preview/intent.json"));
    expect(await api.preview({ kind: "forecast", id: "f-h100-jan31-5", side: "yes", amountUsd: "25000000" })).toEqual(fixture("preview/forecast.json"));
  });
});

// ---------------------------------------------------------------------------
// 2. Fixture content sanity (plan numbers, contract rules)

describe("fixture content", () => {
  const cfg = fixture("config.json");
  test("config: three GPUs in order, default H100, demo dH100 at 600 s, CRE copy verbatim", () => {
    expect(cfg.gpus.map((g: { id: string }) => g.id)).toEqual(["H100", "H200", "B200", "dH100"]);
    expect(cfg.defaultGpu).toBe("H100");
    expect(cfg.demoId).toBe("dH100");
    expect(cfg.gpus[3]).toMatchObject({ id: "dH100", realId: "H100", demo: true, daySecs: 600 });
    expect(cfg.explorer.market).toBe("https://explorer.solana.com/address/{address}?cluster=devnet");
    expect(cfg.cre.badge).toBe("Chainlink CRE");
    expect(cfg.cre.line).toBe("Posted by embr's Chainlink CRE workflow.");
    expect(cfg.cre.standby).toBe("Posted by embr's standby keeper (the CRE run was missed).");
    expect(cfg.cre.tooltip).toStartWith("A Chainlink CRE workflow reads each cloud's posted price");
    expect(cfg.mcpUrl).toStartWith("https://");
  });
  test("prices and bands follow the plan and the band rule", () => {
    expect(fixture("index/H100.today.json").value).toBe("4590000");
    expect(fixture("index/H200.today.json").value).toBe("5400000");
    expect(fixture("index/B200.today.json").value).toBe("7700000");
    const s = fixture("series.json") as { gpu: string; floor: string; cap: string; k: number; n: number; status: string; bandGrade: string }[];
    const by = Object.fromEntries(s.map((x) => [x.gpu, x]));
    expect([by.H100!.floor, by.H100!.cap]).toEqual(["2250000", "9200000"]); // DESIGN.md example
    expect([by.H200!.floor, by.H200!.cap]).toEqual(["2700000", "10800000"]);
    expect([by.B200!.floor, by.B200!.cap]).toEqual(["3850000", "15400000"]);
    expect(by.dH100).toMatchObject({ k: 12, n: 31, status: "active" });
    expect(by.H100).toMatchObject({ k: 0, status: "upcoming", bandGrade: "seeded" });
    for (const x of s) {
      expect(BigInt(x.floor) % 50_000n).toBe(0n);
      expect(BigInt(x.cap) % 50_000n).toBe(0n);
    }
  });
  test("every money field on the wire is a decimal integer string", () => {
    const check = (o: unknown, path: string) => {
      if (Array.isArray(o)) o.forEach((v, i) => check(v, `${path}[${i}]`));
      else if (o && typeof o === "object") {
        for (const [k, v] of Object.entries(o)) {
          if (["value", "price", "floor", "cap", "x0", "fair", "bid", "ask", "paid", "owed", "claimable", "escrow", "budget", "spent", "tusd", "cost", "q", "size", "maxPrice", "triggerValue"].includes(k) && v !== null && typeof v !== "object") {
            expect(typeof v, `${path}.${k}`).toBe("string");
            expect(String(v), `${path}.${k}`).toMatch(/^-?\d+$/);
          }
          check(v, `${path}.${k}`);
        }
      }
    };
    for (const r of manifest.routes) check(fixture(r.file), r.file);
  });
  test("SSE sample: ids are slot:signature:n and data carries type/ts/slot/signature", () => {
    const frames = fixture("sse/demo-day.json") as { id: string; data: SseEvent }[];
    const types = new Set(frames.map((f) => f.data.type));
    for (const t of ["bought", "position_opened", "fix_posted", "fix_applied", "claimed", "quote_updated", "book_updated"]) expect(types.has(t as SseEventType)).toBe(true);
    for (const f of frames) {
      expect(f.id).toMatch(/^\d+:[1-9A-HJ-NP-Za-km-z]{80,90}:\d+$/);
      expect(f.data.slot).toBe(Number(f.id.split(":")[0]));
      expect(f.data.signature).toBe(f.id.split(":")[1]!);
    }
    const fx = frames.find((f) => f.data.type === "fix_posted")!.data as Extract<SseEvent, { type: "fix_posted" }>;
    expect(["cre", "standby"]).toContain(fx.writer);
  });
});

// ---------------------------------------------------------------------------
// 3. Live mock: errors, faucet, actions, SSE

describe("live mock server", () => {
  let srv: ReturnType<typeof startMockServer>;
  let api: ReturnType<typeof createApi>;
  const owner = FIXTURE_OWNER;
  beforeAll(() => {
    srv = startMockServer({ port: 0, tickMs: 0, keepaliveSecs: 1, quiet: true });
    api = createApi({ baseUrl: srv.url });
  });
  afterAll(() => srv.stop());

  test("CORS reflects the origin", async () => {
    const res = await fetch(`${srv.url}/v1/config`, { headers: { origin: "http://localhost:5173" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const pre = await fetch(`${srv.url}/v1/mock/action`, { method: "OPTIONS", headers: { origin: "https://embr.s0nderlabs.com", "access-control-request-method": "POST" } });
    expect(pre.status).toBeLessThan(300);
  });

  test("errors are typed", async () => {
    await expect(api.indexToday("X100" as "H100")).rejects.toMatchObject({ code: "NotFound", status: 404 });
    await expect(api.seriesDetail("nope")).rejects.toBeInstanceOf(EmbrApiError);
    const r = await fetch(`${srv.url}/v1/positions`);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("BadRequest");
    expect((await fetch(`${srv.url}/v1/nothing`)).status).toBe(404);
  });

  test("evidence routes redirect to the files host", async () => {
    const r = await fetch(`${srv.url}/v1/evidence/H100/2026-12-06`, { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json");
    const d = await fetch(`${srv.url}/v1/evidence/demo/SeriesAddr/20799`, { redirect: "manual" });
    expect(d.headers.get("location")).toBe("https://files.embr.s0nderlabs.com/evidence/demo/SeriesAddr/20799.json");
    expect(api.evidenceUrl("H100", "2026-12-06")).toBe(`${srv.url}/v1/evidence/H100/2026-12-06`);
  });

  test("faucet drips once, then cooldown", async () => {
    const wallet = "Fau111111111111111111111111111111111111111";
    const first = await api.faucet({ wallet });
    expect("signature" in first && first.tusd).toBe("1000000000");
    const second = await api.faucet({ wallet });
    expect(second).toMatchObject({ error: "FaucetCooldown" });
    expect("retryAt" in second && typeof second.retryAt).toBe("number");
    // a malformed wallet is a hard BadRequest, not a soft rate limit
    await expect(api.faucet({ wallet: "short" })).rejects.toMatchObject({ code: "BadRequest" });
  });

  test("unknown wallets are seeded like the fixture wallet", async () => {
    const w = "New1111111111111111111111111111111111111111";
    const pos = await api.positions(w);
    expect(pos.length).toBe(4);
    expect(pos.every((p) => p.owner === w)).toBe(true);
    expect((await api.agentAllowances(w)).length).toBe(1);
  });

  test("agent pair + approval lookup", async () => {
    const p = await api.agentPair({ owner, ts: Math.floor(Date.now() / 1000), signature: "mock-signature" });
    expect(p.agentPubkey.length).toBeGreaterThan(30);
    expect(p.mcpUrl).toContain(p.pairingId);
    const al = (await api.agentAllowances(owner))[0]!;
    const ap = await api.agentApproval(al.pendingApprovals[0]!);
    expect(ap).toMatchObject({ state: "pending", owner, side: "long" });
    expect(ap.preview.ok).toBe(true);
  });

  test("SSE: actions and the scripted day arrive in order, wallet filter works, resume works", async () => {
    const got: { ev: SseEvent; id: string | undefined }[] = [];
    const statuses: string[] = [];
    const sub = subscribe({ baseUrl: srv.url, wallet: owner, eventSource: false, onStatus: (s) => statuses.push(s) }, (ev, id) => got.push({ ev, id }));
    await waitFor(() => statuses.includes("open"));

    const series = await api.series();
    const demo = series.find((x) => x.gpu === "dH100")!;
    const r = await api.mock.action({ type: "lockCost", owner, series: demo.address, q: "25000000" });
    expect(r).toMatchObject({ ok: true, events: ["bought", "position_opened", "book_updated"] });
    // someone else's trade must not reach this wallet's stream (book updates do)
    await api.mock.action({ type: "buyLong", owner: "Other11111111111111111111111111111111111111", series: demo.address, q: "1000000" });
    const t = await api.mock.tick();
    expect(t.k).toBe(13);
    await waitFor(() => got.some((g) => g.ev.type === "claimed"));
    const types = got.map((g) => g.ev.type);
    for (const x of ["bought", "position_opened", "book_updated", "fix_posted", "fix_applied", "quote_updated", "claimed"]) expect(types).toContain(x as SseEventType);
    expect(got.filter((g) => g.ev.type === "bought").every((g) => (g.ev as { owner: string }).owner === owner)).toBe(true);
    for (const g of got) expect(g.id).toMatch(/^\d+:\w+:\d+$/);
    // slots never go backwards
    for (let i = 1; i < got.length; i++) expect(got[i]!.ev.slot).toBeGreaterThanOrEqual(got[i - 1]!.ev.slot);
    sub.close();

    // resume with ?since: exactly the frames after that id
    const mid = got[2]!.id!;
    const replay: SseEvent[] = [];
    const sub2 = subscribe({ baseUrl: srv.url, wallet: owner, since: mid, eventSource: false }, (ev) => replay.push(ev));
    await waitFor(() => replay.length >= got.length - 3);
    expect(replay.map((e) => e.type)).toEqual(got.slice(3).map((g) => g.ev.type));
    sub2.close();

    // resume with Last-Event-ID header (what the browser sends on reconnect)
    const ctrl = new AbortController();
    const res = await fetch(`${srv.url}/v1/stream?wallet=${owner}`, { headers: { "last-event-id": got[got.length - 2]!.id! }, signal: ctrl.signal });
    const frames: string[] = [];
    const parser = new SseParser((m) => frames.push(m.data));
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    while (frames.length < 1) {
      const { value } = await reader.read();
      parser.push(dec.decode(value!, { stream: true }));
    }
    ctrl.abort();
    expect(JSON.parse(frames[0]!).type).toBe(got[got.length - 1]!.ev.type);

    // browser reconnect: the URL still carries the first ?since, the header carries the newest id;
    // the header must win or the stream replays frames the client already has
    const ctrl2 = new AbortController();
    const res2 = await fetch(`${srv.url}/v1/stream?wallet=${owner}&since=${encodeURIComponent(got[0]!.id!)}`, { headers: { "last-event-id": got[got.length - 2]!.id! }, signal: ctrl2.signal });
    const frames2: string[] = [];
    const parser2 = new SseParser((m) => frames2.push(m.data));
    const reader2 = res2.body!.getReader();
    while (frames2.length < 1) {
      const { value } = await reader2.read();
      parser2.push(dec.decode(value!, { stream: true }));
    }
    ctrl2.abort();
    expect(JSON.parse(frames2[0]!).signature).toBe(got[got.length - 1]!.ev.signature);

    // unknown since: a resync event
    const rs: SseEvent[] = [];
    const sub3 = subscribe({ baseUrl: srv.url, since: "1:bogus:0", eventSource: false }, (ev) => rs.push(ev));
    await waitFor(() => rs.length > 0);
    expect(rs[0]!.type).toBe("resync");
    sub3.close();
  });

  test("SSE keepalive comment arrives on an idle stream", async () => {
    const ctrl = new AbortController();
    const res = await fetch(`${srv.url}/v1/stream?wallet=Idle1111111111111111111111111111111111111`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    const until = Date.now() + 3000;
    while (!text.includes(": ping") && Date.now() < until) {
      const { value } = await reader.read();
      text += dec.decode(value!, { stream: true });
    }
    ctrl.abort();
    expect(text).toContain(": ping");
    expect(text).toContain("retry: 3000");
  });

  test("SSE through an EventSource implementation (browser path) and its reconnect", async () => {
    const got: SseEvent[] = [];
    const sub = subscribe({ baseUrl: srv.url, wallet: owner, eventSource: FetchEventSource as unknown as typeof EventSource, reconnectMs: 50 }, (ev) => got.push(ev));
    await waitFor(() => FetchEventSource.instances.length > 0 && FetchEventSource.instances[0]!.readyState === 1);
    await api.mock.tick();
    await waitFor(() => got.some((e) => e.type === "fix_posted"));
    expect(sub.lastEventId).toMatch(/^\d+:/);
    // server-side close -> our wrapper reconnects with ?since=<last id>
    FetchEventSource.instances[0]!.fail();
    await waitFor(() => FetchEventSource.instances.length > 1);
    expect(FetchEventSource.instances[1]!.url).toContain(`since=${encodeURIComponent(sub.lastEventId!)}`);
    sub.close();
  });

  test("every mock action type mutates state and emits its events", async () => {
    const w = "Act1111111111111111111111111111111111111111";
    await api.faucet({ wallet: w });
    const series = await api.series();
    const demo = series.find((x) => x.gpu === "dH100")!;
    const h100 = series.find((x) => x.gpu === "H100")!;
    const ok = async (a: Parameters<typeof api.mock.action>[0], events: string[]) => {
      const r = await api.mock.action(a);
      if (!r.ok) throw new Error(`${a.type}: ${r.error} ${r.message ?? ""}`);
      expect(r.events, a.type).toEqual(events as SseEventType[]);
      return r;
    };
    const no = async (a: Parameters<typeof api.mock.action>[0], code: string) => {
      const res = await fetch(`${srv.url}/v1/mock/action`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a) });
      const r = await res.json();
      expect(r.ok, a.type).toBe(false);
      expect(r.error, a.type).toBe(code);
    };
    const tusd = async () => BigInt((await api.holdings(w)).tusd);

    // trading
    const before = await tusd();
    const li = await ok({ type: "lockIncome", owner: w, series: demo.address, q: "10000000" }, ["bought", "position_opened", "book_updated"]);
    expect(await tusd()).toBeLessThan(before);
    await ok({ type: "buyShort", owner: w, series: demo.address, q: "5000000" }, ["bought", "book_updated"]);
    await ok({ type: "sellShort", owner: w, series: demo.address, q: "2000000" }, ["sold", "book_updated"]);
    await ok({ type: "streamOut", owner: w, series: demo.address, side: "short", q: "3000000", daily: false }, ["position_opened"]);
    await no({ type: "buyLong", owner: w, series: demo.address, q: "1234" }, "NotTradeLot");
    await no({ type: "buyLong", owner: w, series: demo.address, q: "10000000", maxPrice: "100000" }, "PriceAboveMax");
    await no({ type: "sellLong", owner: w, series: demo.address, q: "990000000" }, "InsufficientFunds");
    await api.mock.tick();
    const manual = (await api.positions(w)).find((p) => p.side === "short" && !p.daily && p.q === "3000000")!;
    expect(BigInt(manual.claimable)).toBeGreaterThan(0n);
    await ok({ type: "collect", owner: w, position: manual.address }, ["claimed"]);
    expect((await api.positions(w)).find((p) => p.address === manual.address)!.claimable).toBe("0");
    await ok({ type: "setPayout", owner: w, position: manual.address, payee: owner }, []);
    expect((await api.positions(w)).find((p) => p.address === manual.address)!.payee).toBe(owner);
    await no({ type: "setPayout", owner, position: manual.address, payee: owner }, "NotOwner");
    await ok({ type: "exitPosition", owner: w, position: li.created! }, ["unstreamed", "sold", "book_updated"]);
    expect((await api.positions(w)).find((p) => p.address === li.created)!.closed).toBe(true);
    expect((await api.preview({ kind: "exit", position: li.created!, owner: w }))).toMatchObject({ ok: false, error: "PositionClosed" });
    await ok({ type: "mintPair", owner: w, series: h100.address, q: "1000000" }, ["pair_minted"]);
    await ok({ type: "redeemPair", owner: w, series: h100.address, q: "1000000" }, ["pair_redeemed"]);
    await no({ type: "settleTokens", owner: w, series: h100.address, side: "long", q: "1000000" }, "MonthNotFinal");

    // intents
    const it = await ok({ type: "createIntent", owner: w, series: demo.address, side: "long", q: "10000000", triggerKind: "above", triggerValue: "100000", maxPrice: "9000000", expiry: srv.engine.now() + 3600 }, ["intent_created"]);
    expect((await api.intents(w)).find((i) => i.address === it.created)!.state).toBe("open");
    const it2 = await ok({ type: "createIntent", owner: w, series: h100.address, side: "long", q: "10000000", triggerKind: "below", triggerValue: "1000000", maxPrice: "4800000", expiry: srv.engine.now() + 3600 }, ["intent_created"]);
    await no({ type: "executeIntent", intent: it2.created! }, "FixTooOld");
    await ok({ type: "cancelIntent", owner: w, intent: it2.created! }, ["intent_cancelled"]);
    await api.mock.tick(); // the demo index posts a new day: "above $0.10" fires
    const ex = (await api.intents(w)).find((i) => i.address === it.created)!;
    expect(ex.state).toBe("executed");
    expect(ex.executedSignature).toBeDefined();

    // agent pocket
    const agent = "Agt1111111111111111111111111111111111111111";
    const al = await ok({ type: "createAgentAllowance", owner: w, agent, budget: "200000000", capPerTrade: "50000000", tradesPerDay: 2, endTs: srv.engine.now() + 86400 }, ["allowance_created"]);
    await ok({ type: "updateAgentAllowance", owner: w, allowance: al.created!, budget: "300000000", tradesPerDay: 3 }, []);
    expect((await api.agentAllowances(w)).find((a) => a.address === al.created)).toMatchObject({ budget: "300000000", escrow: "300000000", tradesPerDay: 3 });
    await ok({ type: "agentTrade", allowance: al.created!, series: demo.address, side: "long", q: "5000000", maxPrice: "9000000", daily: true }, ["agent_trade", "position_opened", "book_updated"]);
    const appr = await ok({ type: "agentTrade", allowance: al.created!, series: demo.address, side: "long", q: "20000000", maxPrice: "9000000" }, ["agent_approval_needed"]);
    expect((await api.agentApproval(appr.created!)).state).toBe("pending");
    await no({ type: "approveAgentTrade", owner, approval: appr.created! }, "NotOwner");
    await ok({ type: "approveAgentTrade", owner: w, approval: appr.created! }, ["approval_executed", "agent_trade", "position_opened", "book_updated"]);
    expect((await api.agentApproval(appr.created!)).state).toBe("executed");
    await ok({ type: "revokeAgentAllowance", owner: w, allowance: al.created! }, ["allowance_revoked"]);
    const refused = await (await fetch(`${srv.url}/v1/mock/action`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "agentTrade", allowance: al.created, series: demo.address, side: "long", q: "1000000", maxPrice: "9000000" }) })).json();
    expect(refused).toMatchObject({ ok: false, error: "AllowanceRevoked" });
    expect(srv.engine.ring.at(-1)!.ev.type).toBe("agent_refused");

    // forecasts
    const f0 = (await api.forecasts({ gpu: "H100" })).find((f) => f.state === "open")!;
    await ok({ type: "betForecast", owner: w, id: f0.id, side: "yes", amountUsd: "10000000" }, ["forecast_bet"]);
    expect(BigInt((await api.forecasts({ gpu: "H100" })).find((f) => f.id === f0.id)!.yesPrice)).toBeGreaterThan(BigInt(f0.yesPrice));
    expect((await api.holdings(w)).forecasts.find((h) => h.id === f0.id)).toBeDefined();
    await no({ type: "settleForecast", id: f0.id }, "ForecastNotResolvable");
    await no({ type: "settleForecast", id: "f-h100-first-450" }, "ForecastClosed");
    await no({ type: "redeemForecast", owner: w, id: f0.id }, "ForecastNotSettled");
    await no({ type: "nonsense" } as never, "BadRequest");

    // activity for this wallet reflects what happened, newest first
    const act = await api.activity({ wallet: w, limit: 100 });
    const at = act.map((a) => a.type);
    for (const x of ["faucet_dripped", "bought", "sold", "position_opened", "claimed", "intent_created", "intent_executed", "intent_cancelled", "allowance_created", "agent_trade", "agent_approval_needed", "approval_executed", "allowance_revoked", "forecast_bet"]) expect(at).toContain(x as ActivityType);
    for (let i = 1; i < act.length; i++) expect(act[i]!.ts).toBeLessThanOrEqual(act[i - 1]!.ts);
  });
});

// ---------------------------------------------------------------------------
// 4. Engine-level: the demo month runs to the end and rolls over

describe("limit orders (mock)", () => {
  test("place escrows, /v1/orders lists, cancel by id refunds, post-only cannot cross", async () => {
    const srv = startMockServer({ port: 0, tickMs: 0, keepaliveSecs: 1, quiet: true });
    try {
      const api = createApi({ baseUrl: srv.url });
      const w = "LimitTest11111111111111111111111111111111111";
      await api.faucet({ wallet: w });
      const demo = (await api.series()).find((x) => x.gpu === "dH100" && x.status === "active")!;
      const book = await api.book(demo.address, "long");
      expect(book.openBook).toBe(true);
      const best = BigInt(book.asks[0]!.price);
      const before = BigInt((await api.holdings(w)).tusd);
      const price = best - 50_000n - (best % 10_000n); // $0.05 under the best ask, on a tick
      const r = await api.mock.action({ type: "placeLimit", owner: w, series: demo.address, side: "long", way: "buy", q: "2000000", price: price.toString() });
      expect(r.ok).toBe(true);
      const o = await api.orders(w);
      expect(o.orders.length).toBe(1);
      expect(o.orders[0]!).toMatchObject({ series: demo.address, side: "long", way: "buy", price: price.toString(), q: "2000000" });
      expect(o.orders[0]!.id).toMatch(/^b-\d+-\d+$/);
      expect(BigInt((await api.holdings(w)).tusd)).toBe(before - price * 2n);
      const cross = await api.mock.action({ type: "placeLimit", owner: w, series: demo.address, side: "long", way: "buy", q: "1000000", price: (best + 10_000n).toString() }).catch((e) => e);
      expect(JSON.stringify(cross)).toContain("BadParams");
      const c = await api.mock.action({ type: "cancelLimit", owner: w, series: demo.address, side: "long", orders: [o.orders[0]!.id] });
      expect(c.ok).toBe(true);
      expect((await api.orders(w)).orders).toEqual([]);
      expect(BigInt((await api.holdings(w)).tusd)).toBe(before);
    } finally {
      srv.stop();
    }
  });

  test("a crossing buy bigger than the best level takes that level and rests the rest (like Phoenix)", async () => {
    const srv = startMockServer({ port: 0, tickMs: 0, keepaliveSecs: 1, quiet: true });
    try {
      const api = createApi({ baseUrl: srv.url });
      const w = "LimitTest22222222222222222222222222222222222";
      await api.faucet({ wallet: w });
      const demo = (await api.series()).find((x) => x.gpu === "dH100" && x.status === "active")!;
      const lvl = (await api.book(demo.address, "long")).asks[0]!;
      const price = BigInt(lvl.price), size = BigInt(lvl.size), q = size + 10_000_000n;
      const before = BigInt((await api.holdings(w)).tusd);
      const r = await api.mock.action({ type: "placeLimit", owner: w, series: demo.address, side: "long", way: "buy", q: q.toString(), price: price.toString(), postOnly: false });
      expect(r.ok).toBe(true);
      const o = await api.orders(w);
      expect(o.orders.length).toBe(1);
      expect(o.orders[0]!).toMatchObject({ way: "buy", price: price.toString(), q: "10000000" });
      expect(o.seats).toEqual([{ series: demo.address, side: "long" }]); // its next order claims no seat
      const h = await api.holdings(w);
      expect(BigInt(h.tusd)).toBe(before - (size * price) / 1_000_000n - (10_000_000n * price) / 1_000_000n);
      const c = await api.mock.action({ type: "cancelLimit", owner: w, series: demo.address, side: "long", orders: [o.orders[0]!.id] });
      expect(c.ok).toBe(true);
      expect(BigInt((await api.holdings(w)).tusd)).toBe(before - (size * price) / 1_000_000n);
      // History, the same rows as the live relay writes
      const rows = (await api.activity({ wallet: w, limit: 5 })).map((x) => x.summary);
      expect(rows.some((t) => /^Placed a buy order for .* at \$[0-9.]+: .* bought at once, the rest waits in the order book$/.test(t))).toBe(true);
      expect(rows.some((t) => /^Cancelled an order on .*: \$[0-9.,]+ back$/.test(t))).toBe(true);
    } finally {
      srv.stop();
    }
  });
});

describe("demo month rollover", () => {
  test("k reaches N, positions close, next month lists with RULE or SEEDED band", () => {
    const e = new MockEngine({ frozenNow: FIXTURE_NOW });
    const demo0 = e.seriesList("dH100")[0]!;
    const types: string[] = [];
    e.subscribers.add({ send: (x) => types.push(x.ev.type) });
    for (let i = demo0.k; i < demo0.n; i++) e.tick();
    const fin = e.seriesDetail(demo0.address)!;
    expect(fin.k).toBe(31);
    expect(fin.status).toBe("final");
    expect(fin.fixes.length).toBe(31);
    expect(types).toContain("series_settled");
    const daily = e.positionsOf(FIXTURE_OWNER).filter((p) => p.series === demo0.address && p.daily);
    expect(daily.every((p) => p.closed)).toBe(true);
    // settle Long and Short tokens at k == N
    const r = e.action({ type: "settleTokens", owner: FIXTURE_OWNER, series: demo0.address, side: "long", q: "10000000" });
    expect(r).toMatchObject({ ok: true, events: ["settled_tokens"] });
    // next tick rolls over to January (demo clock)
    const t = e.tick();
    expect(types).toContain("demo_rollover");
    const list = e.seriesList("dH100");
    expect(list.length).toBe(2);
    const jan = list.find((x) => x.address === t.series)!;
    expect(jan.month).toBe(24324);
    expect(jan.k).toBe(1);
    expect(["rule", "seeded"]).toContain(jan.bandGrade);
    expect(e.config().tokens.some((x) => x.series === jan.address)).toBe(true);

    // a wallet seeded early in the new month: nothing opened past today's k, collect never pays < 0
    const fresh = "Late111111111111111111111111111111111111111";
    const mine = e.positionsOf(fresh).filter((p) => p.series === jan.address);
    expect(mine.length).toBeGreaterThan(0);
    for (const p of mine) {
      expect(p.openedK).toBeLessThanOrEqual(jan.k);
      expect(BigInt(p.paid)).toBeLessThanOrEqual(BigInt(p.owed));
    }
    const amounts: bigint[] = [];
    e.subscribers.add({ send: (x) => x.ev.type === "claimed" && amounts.push(BigInt((x.ev as { amount: string }).amount)) });
    for (const p of mine.filter((p) => !p.closed)) e.action({ type: "collect", owner: fresh, position: p.address });
    for (let i = 0; i < 3; i++) e.tick();
    expect(amounts.length).toBeGreaterThan(0);
    expect(amounts.every((a) => a >= 0n)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 5. format.ts and registry.ts

describe("format + registry", () => {
  test("money", () => {
    expect(usd("4590000")).toBe("$4.59");
    expect(usd("-1250000", { sign: true })).toBe("-$1.25");
    expect(usd("1250000", { sign: true })).toBe("+$1.25");
    expect(usd("-4000")).toBe("$0.00"); // sign follows the rounded value
    expect(usd("4000", { sign: true })).toBe("$0.00");
    expect(floorTo("-15000", 10000)).toBe("-20000"); // DOWN, not toward zero
    expect(floorTo("15000", 10000)).toBe("10000");
    expect(floorTo("-20000", 10000)).toBe("-20000");
    expect(usd("1234567890000")).toBe("$1,234,567.89");
    expect(usd("2500000000", { compact: true })).toBe("$2.5K");
    expect(usd("4595000")).toBe("$4.60"); // half away from zero at the cent
    expect(usd("4588387", { decimals: 4 })).toBe("$4.5884");
    expect(perHour("4590000")).toBe("$4.59/hr");
    expect(parseUsd("$1,250.25")).toBe("1250250000");
    expect(parseUsd("4.6")).toBe("4600000");
    expect(() => parseUsd("4.1234567")).toThrow();
    expect(() => parseUsd("abc")).toThrow();
    expect(parseTokens("12.5")).toBe("12500000");
    expect(tokens("12500000")).toBe("12.5");
    expect(tokens("100000000")).toBe("100");
    expect(sol("50000000")).toBe("0.0500 SOL");
    expect(bps(65)).toBe("0.65%");
  });
  test("calendar", () => {
    expect(daysFromCivil(2026, 12, 6)).toBe(20793);
    expect(isoDate(20793)).toBe("2026-12-06");
    expect(isoDate(0)).toBe("1970-01-01");
    expect(monthLabel(24324)).toBe("January 2027");
    expect(firstDayOf(24324)).toBe(daysFromCivil(2027, 1, 1));
    expect(daysIn(24324)).toBe(31);
    expect(daysIn(2028 * 12 + 1)).toBe(29);
    expect(countdown(252)).toBe("4m 12s");
    expect(countdown(0)).toBe("now");
  });
  test("registry", () => {
    expect(tokenSymbol("H100", 24324, "long")).toBe("H100JAN27L");
    expect(tokenSymbol("H100", 24324, "long").length).toBeLessThanOrEqual(10);
    expect(tokenName("dH100", 24323, "short")).toBe("embr dH100 December 2026 Short");
    expect(realGpuOf("dH100")).toBe("H100");
    expect(explorerTx("abc")).toBe("https://explorer.solana.com/tx/abc?cluster=devnet");
  });
});

// ---------------------------------------------------------------------------
// helpers

async function waitFor(cond: () => boolean, ms = 4000): Promise<void> {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** Minimal EventSource on top of fetch, to drive sse.ts's browser path under Bun. */
class FetchEventSource {
  static instances: FetchEventSource[] = [];
  readyState = 0;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string; lastEventId: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private ctrl = new AbortController();
  constructor(readonly url: string) {
    FetchEventSource.instances.push(this);
    void this.run();
  }
  private async run() {
    try {
      const res = await fetch(this.url, { signal: this.ctrl.signal });
      this.readyState = 1;
      this.onopen?.({});
      let last = "";
      const p = new SseParser((m) => {
        if (m.id) last = m.id;
        this.onmessage?.({ data: m.data, lastEventId: last });
      });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        p.push(dec.decode(value, { stream: true }));
      }
    } catch {
      /* aborted */
    }
  }
  /** Simulate the browser giving up (readyState CLOSED + error). */
  fail() {
    this.ctrl.abort();
    this.readyState = 2;
    this.onerror?.({});
  }
  close() {
    this.ctrl.abort();
    this.readyState = 2;
  }
}
