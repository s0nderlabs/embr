// Writes packages/client/fixtures/** from the mock engine at the fixed fixture instant
// (Mon Dec 7 2026 09:00 UTC). Run: bun run --cwd apps/api gen:fixtures
// The mock server in frozen mode (MOCK_FROZEN=1) returns exactly these bodies for every GET route.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { GpuId, SeriesItem, Side } from "@embr/client/src/types";
import { CRE_FORWARDER, FIXTURE_AGENT, FIXTURE_NOW, FIXTURE_OWNER, KEEPER, MockEngine, USD_MINT } from "../src/mock/engine";
import { isoDate, monthLabel } from "@embr/client/src/format";

const OUT = resolve(import.meta.dir, "../../../packages/client/fixtures");
const manifest: { method: "GET" | "POST"; route: string; file: string; note?: string }[] = [];

function write(file: string, data: unknown) {
  const p = join(OUT, file);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
}
function add(method: "GET" | "POST", route: string, file: string, data: unknown, note?: string) {
  write(file, data);
  manifest.push(note ? { method, route, file, note } : { method, route, file });
}

const key = (x: SeriesItem) => `${x.gpu}-${isoDate(x.startDay).slice(0, 7)}`;

export function generate(): number {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const e = new MockEngine({ frozenNow: FIXTURE_NOW });
  const owner = FIXTURE_OWNER;
  const gpus: GpuId[] = ["H100", "H200", "B200", "dH100"];

  // ---- read routes (rendered before any mutation)
  add("GET", "/v1/config", "config.json", e.config());
  add("GET", `/v1/holdings?owner=${owner}`, "holdings.json", e.holdings(owner));
  for (const g of gpus) {
    add("GET", `/v1/index/${g}/today`, `index/${g}.today.json`, e.indexToday(g));
    add("GET", `/v1/index/${g}/history`, `index/${g}.history.json`, e.indexHistory(g));
    add("GET", `/v1/explain/${g}`, `explain/${g}.json`, e.explain(g));
    add("GET", `/v1/method/${g}`, `method/${g}.json`, e.method(g));
  }
  const series = e.seriesList();
  add("GET", "/v1/series", "series.json", series);
  add("GET", "/v1/series?gpu=H100", "series.H100.json", e.seriesList("H100"));
  for (const x of series) {
    const k = key(x);
    add("GET", `/v1/series/${x.address}`, `series/${k}.json`, e.seriesDetail(x.address));
    add("GET", `/v1/quotes/${x.address}`, `quotes/${k}.json`, e.quotes(x.address));
    for (const side of ["long", "short"] as Side[]) {
      add("GET", `/v1/book/${x.address}?side=${side}`, `book/${k}.${side}.json`, e.book(x.address, side));
      add("GET", `/v1/trades/${x.address}?side=${side}&limit=20`, `trades/${k}.${side}.json`, e.trades(x.address, side, 20));
    }
  }
  add("GET", `/v1/positions?owner=${owner}`, "positions.json", e.positionsOf(owner));
  add("GET", `/v1/intents?owner=${owner}`, "intents.json", e.intentsOf(owner));
  add("GET", `/v1/orders?owner=${owner}`, "orders.json", e.ordersOf(owner));
  add("GET", "/v1/activity?limit=30", "activity.json", e.activity(undefined, 30));
  add("GET", `/v1/activity?wallet=${owner}&limit=30`, "activity.wallet.json", e.activity(owner, 30));
  add("GET", "/v1/stats", "stats.json", e.stats());
  add("GET", "/v1/learn/who-runs-on-what", "learn/who-runs-on-what.json", e.whoRunsOnWhat());
  add("GET", "/v1/news", "news.json", e.news());
  add("GET", "/v1/phoenix/compute-chain", "phoenix/compute-chain.json", e.computeChain());
  add("GET", "/v1/forecasts", "forecasts.json", e.forecastsList());
  add("GET", `/v1/agent/allowances?owner=${owner}`, "agent/allowances.json", e.allowancesOf(owner));
  const approvalId = e.allowancesOf(owner)[0]!.pendingApprovals[0]!;
  add("GET", `/v1/agent/approvals/${approvalId}`, "agent/approval.json", e.approval(approvalId));
  add("GET", "/health", "health.json", { ok: true, mock: true, now: e.now() });
  add("GET", "/status", "status.json", e.status());

  const demo = series.find((x) => x.gpu === "dH100")!;
  const h100 = series.find((x) => x.gpu === "H100")!;
  const pos = e.positionsOf(owner);
  add("POST", "/v1/preview", "preview/trade.lockCost.json", e.preview({ kind: "trade", series: h100.address, side: "long", action: "buy", q: "100000000", daily: true }), 'body {kind:"trade", series:<H100 Jan>, side:"long", action:"buy", q:"100000000", daily:true}');
  add("POST", "/v1/preview", "preview/trade.lockIncome.json", e.preview({ kind: "trade", series: demo.address, side: "short", action: "buy", q: "40000000", daily: true }), 'body {kind:"trade", series:<dH100 Dec>, side:"short", action:"buy", q:"40000000", daily:true}');
  add("POST", "/v1/preview", "preview/trade.sell.json", e.preview({ kind: "trade", series: h100.address, side: "long", action: "sell", q: "20000000" }), 'body {kind:"trade", series:<H100 Jan>, side:"long", action:"sell", q:"20000000"}');
  add("POST", "/v1/preview", "preview/trade.tooBig.json", e.preview({ kind: "trade", series: demo.address, side: "long", action: "buy", q: "5000000000" }), "more than the book holds: ok:false, error NotEnoughLiquidity");
  add("POST", "/v1/preview", "preview/exit.json", e.preview({ kind: "exit", position: pos.find((p) => p.daily && !p.closed && p.gpu === "dH100")!.address, owner }), 'body {kind:"exit", position, owner}');
  add("POST", "/v1/preview", "preview/intent.json", e.preview({ kind: "intent", series: h100.address, side: "long", q: "50000000", maxPrice: "4500000", expiry: FIXTURE_NOW + 21 * 86400 }), 'body {kind:"intent", ...}');
  add("POST", "/v1/preview", "preview/forecast.json", e.preview({ kind: "forecast", id: "f-h100-jan31-5", side: "yes", amountUsd: "25000000" }), 'body {kind:"forecast", id, side:"yes", amountUsd:"25000000"}');

  // ---- write routes (each on a fresh engine so the read fixtures above stay untouched)
  const fresh = () => new MockEngine({ frozenNow: FIXTURE_NOW });
  add("POST", "/v1/faucet", "faucet.ok.json", fresh().faucet({ wallet: "Fresh1111111111111111111111111111111111111" }).body, "a wallet that never dripped");
  add("POST", "/v1/faucet", "faucet.cooldown.json", (() => { const x = fresh(); x.faucet({ wallet: owner }); return x.faucet({ wallet: owner }).body; })(), "HTTP 429 body");
  add("POST", "/v1/agent/pair", "agent/pair.json", fresh().agentPair(owner), "body {owner}");
  {
    const x = fresh();
    add("POST", "/v1/mock/action", "mock/action.lockCost.json", x.action({ type: "lockCost", owner, series: demo.address, q: "25000000" }), "mock only");
    const al = x.allowancesOf(owner)[0]!;
    add("POST", "/v1/mock/action", "mock/action.agentTrade.ok.json", x.action({ type: "agentTrade", allowance: al.address, series: demo.address, side: "long", q: "10000000", maxPrice: "4800000" }), "within caps");
    add("POST", "/v1/mock/action", "mock/action.agentTrade.approval.json", x.action({ type: "agentTrade", allowance: al.address, series: h100.address, side: "long", q: "50000000", maxPrice: "4800000" }), "above the cap per trade: approval needed");
    x.action({ type: "agentTrade", allowance: al.address, series: demo.address, side: "long", q: "10000000", maxPrice: "4800000" }); // third trade today
    add("POST", "/v1/mock/action", "mock/action.agentTrade.refused.json", x.action({ type: "agentTrade", allowance: al.address, series: demo.address, side: "long", q: "10000000", maxPrice: "4800000" }), "trades per day used up: refused (HTTP 409)");
  }

  // ---- one scripted demo day on the SSE stream (what /v1/stream sends every 30 s in the mock)
  {
    const x = fresh();
    x.action({ type: "lockCost", owner, series: demo.address, q: "25000000" });
    x.tick();
    write("sse/demo-day.json", x.ring.map((r) => ({ id: r.id, data: r.ev })));
    manifest.push({ method: "GET", route: "/v1/stream?wallet=<owner>", file: "sse/demo-day.json", note: "one lockCost action then one scripted demo day; each item is one SSE frame (id + data)" });
  }

  // ---- decoded on-chain accounts (camelCase, integers as decimal strings), for decoder tests
  const se = e.getSeries(demo.address)!;
  const gpuState = e.gpu("dH100")!;
  const p0 = [...e.positions.values()].find((p) => p.owner === owner && p.series === demo.address)!;
  const it0 = [...e.intents.values()].find((i) => i.owner === owner && i.state === "open")!;
  const al0 = [...e.allowances.values()].find((a) => a.owner === owner)!;
  const ap0 = e.approvals.get(approvalId)!;
  const str = (v: bigint | number) => v.toString();
  write("accounts/Config.json", {
    admin: "Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6", usdMint: USD_MINT, faucetOperators: [KEEPER, "11111111111111111111111111111111"],
    creForwarder: CRE_FORWARDER, creWorkflowOwner: "0x" + "00".repeat(20), creWorkflowName: "embr-fix00",
    dripAmount: "1000000000", dripLamports: "50000000", dripPeriodSecs: 3600, faucetCapTotal: "10000000000000", faucetDripped: "48000000000",
    phoenixProgram: e.config().phoenixProgramId, bump: 255,
  });
  write("accounts/GpuIndex.dH100.json", {
    gpuId: "dH100", label: "H100 demo", posters: [KEEPER, "11111111111111111111111111111111"], demo: true, daySecs: gpuState.daySecs, epochTs: gpuState.epochTs,
    epochDay: gpuState.epochDay, graceSecs: 120, methodHash: gpuState.methodHash, firstDay: gpuState.firstDay, firstValue: str(gpuState.fixes.get(gpuState.firstDay)!.value),
    hasFirst: true, nextDay: gpuState.nextDay, lastValue: str(gpuState.fixes.get(gpuState.nextDay - 1)!.value),
    ring: [...gpuState.fixes.values()].map((f) => ({ slot: f.day % 64, day: f.day, value: str(f.value), status: f.status.toUpperCase(), flags: f.writer === "cre" ? 2 : 0, n: f.n, postedTs: f.postedTs, evidenceHash: f.evidenceHash })),
    ringNote: "only used slots shown; the account holds 64",
    bump: 254,
  });
  write("accounts/Series.dH100-2026-12.json", {
    gpuIndex: "dH100 GpuIndex PDA", longMint: se.longMint, shortMint: se.shortMint, vault: se.vault, longMarket: se.markets.long, shortMarket: se.markets.short,
    month: se.month, startDay: se.startDay, n: se.n, startTs: se.startTs, daySecs: se.daySecs, floor: str(se.floor), cap: str(se.cap), x0: str(se.x0),
    bandGrade: se.bandGrade.toUpperCase(), methodHash: gpuState.methodHash, k: se.k, s: str(se.s), lastX: str(se.lastX ?? 0n), ledger: "0", nextPositionId: str(se.nextPositionId),
    longInPositions: "0", shortInPositions: "0", bump: 253, vaultBump: 252,
  });
  write("accounts/Position.json", {
    series: p0.series, owner: p0.owner, payee: p0.payee, rentPayer: p0.rentPayer, id: str(p0.id), nonce: str(p0.nonce), side: p0.side === "long" ? 0 : 1,
    daily: p0.daily, closed: p0.closed, openedK: p0.openedK, q: str(p0.q), paid: str(p0.paid), bump: 251,
  });
  write("accounts/Intent.json", {
    owner: it0.owner, series: it0.series, rentPayer: it0.owner, nonce: str(it0.nonce), positionNonce: str(it0.positionNonce), side: it0.side === "long" ? 0 : 1,
    q: str(it0.q), triggerKind: it0.triggerKind === "above" ? 0 : 1, triggerValue: str(it0.triggerValue), maxPrice: str(it0.maxPrice), daily: it0.daily,
    expiry: it0.expiry, createdDay: it0.createdDay, escrow: str(it0.escrow), bump: 250,
  });
  write("accounts/AgentAllowance.json", {
    owner: al0.owner, agent: al0.agent, rentPayer: al0.owner, budget: str(al0.budget), spent: str(al0.spent), escrow: str(al0.escrow), capPerTrade: str(al0.capPerTrade),
    tradesPerDay: al0.tradesPerDay, tradesToday: al0.tradesToday, dayStartTs: al0.dayStartTs, endTs: al0.endTs, revoked: al0.revoked, createdTs: al0.createdTs, bump: 249,
  });
  write("accounts/Approval.json", {
    allowance: ap0.allowance, series: ap0.series, side: ap0.side === "long" ? 0 : 1, q: str(ap0.q), maxPrice: str(ap0.maxPrice), daily: ap0.daily,
    expiresTs: ap0.expiresTs, state: 0, bump: 248,
  });
  write("accounts/FaucetUser.json", { nextDripTs: FIXTURE_NOW - 3600, total: "1000000000", bump: 247 });

  write("manifest.json", {
    generatedFrom: "apps/api/scripts/gen-fixtures.ts",
    instant: FIXTURE_NOW,
    instantIso: new Date(FIXTURE_NOW * 1000).toISOString(),
    owner,
    agent: FIXTURE_AGENT,
    series: Object.fromEntries(series.map((x) => [key(x), { address: x.address, label: `${x.gpu} ${monthLabel(x.month)}` }])),
    routes: manifest,
  });
  return manifest.length;
}

if (import.meta.main) {
  const n = generate();
  console.log(`wrote ${n} route fixtures to ${OUT}`);
}
