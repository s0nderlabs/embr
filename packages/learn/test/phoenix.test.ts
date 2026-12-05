import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildComputeChain,
  computeChainFixture,
  usSessionLikelyOpen,
  withClockState,
  createComputeChainSource,
  fundingSentence,
  mapMarket,
  pct2,
  per1000PerDayMicro,
  PHOENIX_API,
  type PhoenixStatsLatest,
  type PhoenixTransition,
} from "../src/phoenix";

// Saved live responses from perp-api.phoenix.trade, 2026-12-05 ~15:25 UTC (a Saturday:
// US markets shut, Phoenix in impact pricing). Trimmed to the strip plus two other markets.
const here = import.meta.dir;
const STATS: PhoenixStatsLatest = JSON.parse(
  readFileSync(join(here, "fixtures/phoenix-stats-latest.sample.json"), "utf8"),
);
const TRANSITIONS: PhoenixTransition[] = Object.values(
  JSON.parse(readFileSync(join(here, "fixtures/phoenix-transitions.sample.json"), "utf8")),
);
const CLIENT_FIXTURE = JSON.parse(
  readFileSync(join(here, "../../client/fixtures/phoenix/compute-chain.json"), "utf8"),
);

// Times used below. SAMPLE_NOW = when the sample was taken (Sat Dec 5 2026, ~15:25 UTC).
const SAMPLE_NOW = 1796484328000;
const TUE_NOON_NY = Date.parse("2026-12-08T17:00:00Z"); // Tue 12:00 in New York
const SAT_NOON_NY = Date.parse("2026-12-12T17:00:00Z"); // Sat 12:00 in New York

function statsFor(symbol: string) {
  const s = STATS.markets.find((m) => m.symbol === symbol);
  if (!s) throw new Error(symbol);
  return s;
}

describe("mapping one Phoenix market", () => {
  test("NVDA from the saved sample", () => {
    const m = mapMarket(statsFor("NVDA"), "NVIDIA");
    expect(m).toEqual({
      symbol: "NVDA",
      name: "NVIDIA",
      mark: "132850000", // 132.85 dollars in micro-dollars
      change24h: "-2.93", // (132.85 - 136.86) / 136.86
      fundingAnnualPct: "40.00", // annualized_funding_rate 39.9957 is already a percent
      per1000PerDay: "1095890", // 1000 * 40% / 365 = $1.09589
      payer: "longs", // positive funding: longs pay shorts (Phoenix docs, "Funding")
      sentence: "Longs pay shorts about $1.10 a day per $1,000.",
    });
  });

  test("annualized funding equals the 8h rate x 3 x 365 (fields are percents, not fractions)", () => {
    for (const s of STATS.markets) {
      const raw = s as unknown as { eight_hour_funding_rate: number };
      expect(Math.abs(raw.eight_hour_funding_rate * 3 * 365 - s.annualized_funding_rate)).toBeLessThan(0.01);
    }
  });

  test("negative funding means shorts pay longs", () => {
    const m = mapMarket({ ...statsFor("NVDA"), annualized_funding_rate: -3.1 }, "NVIDIA");
    expect(m.payer).toBe("shorts");
    expect(m.fundingAnnualPct).toBe("-3.10");
    expect(m.per1000PerDay).toBe("84931");
    expect(m.sentence).toBe("Shorts pay longs about $0.08 a day per $1,000.");
  });

  test("funding that rounds to zero is 'none' and never '-0.00'", () => {
    const m = mapMarket({ ...statsFor("NBIS"), annualized_funding_rate: -0.001 }, "Nebius");
    expect(m.fundingAnnualPct).toBe("0.00");
    expect(m.payer).toBe("none");
    expect(m.per1000PerDay).toBe("0");
    expect(m.sentence).toBe("Nobody pays funding right now.");
  });

  test("tiny funding says less than a cent", () => {
    expect(fundingSentence("longs", 3_000)).toBe("Longs pay shorts less than $0.01 a day per $1,000.");
  });

  test("reproduces every figure in the client fixture from its own funding percents", () => {
    for (const fx of CLIENT_FIXTURE.markets) {
      const pct = Number(fx.fundingAnnualPct);
      const perDay = fx.payer === "none" ? 0 : per1000PerDayMicro(pct);
      expect(String(perDay)).toBe(fx.per1000PerDay);
      expect(fundingSentence(fx.payer, perDay)).toBe(fx.sentence);
    }
  });

  test("bad marks are rejected", () => {
    expect(() => mapMarket({ ...statsFor("AMD"), mark_price: Number.NaN }, "AMD")).toThrow();
    expect(() => mapMarket({ ...statsFor("AMD"), mark_price: 0 }, "AMD")).toThrow();
  });

  test("pct2", () => {
    expect(pct2(-0.004)).toBe("0.00");
    expect(pct2(1.005)).toMatch(/^1\.0[01]$/);
    expect(pct2(-2.931)).toBe("-2.93");
  });
});

describe("building the strip", () => {
  const strip = buildComputeChain(STATS, TRANSITIONS, SAMPLE_NOW);

  test("has the four compute-chain markets in order, and nothing else", () => {
    expect(strip.markets.map((m) => m.symbol)).toEqual(["NVDA", "AMD", "CRWV", "NBIS"]);
    expect(strip.markets.map((m) => m.name)).toEqual(["NVIDIA", "AMD", "CoreWeave", "Nebius"]);
  });

  test("matches the CONTRACT shape key for key (same keys as the client fixture)", () => {
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(strip)).toEqual([...keys(CLIENT_FIXTURE), "weekendNote"].sort());
    for (const m of strip.markets) expect(keys(m)).toEqual(keys(CLIENT_FIXTURE.markets[0]));
    for (const r of strip.twoWays) expect(keys(r)).toEqual(keys(CLIENT_FIXTURE.twoWays[0]));
    expect(strip.markets.every((m) => /^\d+$/.test(m.mark) && /^\d+$/.test(m.per1000PerDay))).toBe(true);
  });

  test("weekend: closed, with a note naming the reopen time", () => {
    expect(strip.marketOpen).toBe(false);
    expect(strip.weekendNote).toBe(
      "US markets are closed, so Phoenix moves these prices from its own order book until they reopen (Mon Dec 7, 01:00 UTC).",
    );
  });

  test("open when every strip market is open, and then no note", () => {
    const open = TRANSITIONS.map((t) => ({ ...t, currentState: "open" }));
    const s = buildComputeChain(STATS, open, SAMPLE_NOW);
    expect(s.marketOpen).toBe(true);
    expect(s.weekendNote).toBeUndefined();
  });

  test("no calendar answer: never claims closed in words, open/closed from the clock", () => {
    const weekday = buildComputeChain(STATS, [], TUE_NOON_NY);
    expect(weekday.marketOpen).toBe(true);
    expect(weekday.weekendNote).toBeUndefined();
    const weekend = buildComputeChain(STATS, [], SAT_NOON_NY);
    expect(weekend.marketOpen).toBe(false);
    expect(weekend.weekendNote).toBeUndefined();
  });

  test("a reopen time already in the past is never printed", () => {
    const s = buildComputeChain(STATS, TRANSITIONS, Date.parse("2026-12-07T02:00:00Z"));
    expect(s.marketOpen).toBe(false); // Phoenix said so
    expect(s.weekendNote).toBe("US markets are closed, so Phoenix moves these prices from its own order book until they reopen.");
  });

  test("asOf is the newest Phoenix timestamp, in seconds", () => {
    expect(strip.asOf).toBe(1796484328);
  });

  test("context-only wording: no hedge claims, credit present", () => {
    const text = JSON.stringify(strip).toLowerCase();
    expect(text).not.toContain("hedge");
    expect(text).not.toContain(String.fromCharCode(0x2014));
    expect(strip.credit).toBe("Prices from Phoenix.");
    expect(strip.twoWays.find((r) => r.venue === "phoenix")?.line).toContain("not a GPU-hour price");
  });

  test("skips a missing market, fails only when all four are missing", () => {
    const three = { markets: STATS.markets.filter((m) => m.symbol !== "AMD") };
    expect(buildComputeChain(three, TRANSITIONS, SAMPLE_NOW).markets.map((m) => m.symbol)).toEqual(["NVDA", "CRWV", "NBIS"]);
    expect(() => buildComputeChain({ markets: [] }, TRANSITIONS, SAMPLE_NOW)).toThrow();
  });

  test("the bundled fallback equals the strip built from the saved sample", () => {
    expect(computeChainFixture(SAMPLE_NOW)).toEqual(withClockState(strip, SAMPLE_NOW));
  });

  test("the fallback never carries a dated note, and takes open/closed from the clock", () => {
    const raw = JSON.parse(readFileSync(join(here, "../fixtures/compute-chain.json"), "utf8"));
    expect(raw.weekendNote).toBeUndefined();
    expect(computeChainFixture(TUE_NOON_NY).marketOpen).toBe(true);
    expect(computeChainFixture(TUE_NOON_NY).weekendNote).toBeUndefined();
    const sat = computeChainFixture(SAT_NOON_NY);
    expect(sat.marketOpen).toBe(false);
    expect(sat.weekendNote).not.toMatch(/UTC/);
  });

  test("clock estimate follows Phoenix's calendar edges (Fri 20:00 to Sun 20:00 New York)", () => {
    expect(usSessionLikelyOpen(Date.parse("2026-12-12T00:59:00Z"))).toBe(true); // Fri 19:59 NY
    expect(usSessionLikelyOpen(Date.parse("2026-12-12T01:00:00Z"))).toBe(false); // Fri 20:00 NY
    expect(usSessionLikelyOpen(Date.parse("2026-12-14T00:59:00Z"))).toBe(false); // Sun 19:59 NY
    expect(usSessionLikelyOpen(Date.parse("2026-12-14T01:00:00Z"))).toBe(true); // Sun 20:00 NY
    expect(usSessionLikelyOpen(SAMPLE_NOW)).toBe(false); // the sample's Saturday
  });
});

describe("cache and fallback", () => {
  function fakeFetch(fail: { value: boolean }, calls: string[]) {
    return (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (fail.value) throw new Error("network down");
      if (url.endsWith("/v1/markets/stats/latest")) return Response.json(STATS);
      const sym = url.split("/v1/market/")[1]?.split("/")[0];
      const t = TRANSITIONS.find((x) => x.market === sym);
      return t ? Response.json(t) : new Response("{}", { status: 404 });
    }) as typeof fetch;
  }

  test("calls the documented endpoints, then serves from cache for 60 s", async () => {
    let t = 1_000_000;
    const calls: string[] = [];
    const src = createComputeChainSource({ fetch: fakeFetch({ value: false }, calls), now: () => t });
    const a = await src.get();
    expect(a.origin).toBe("live");
    expect(calls).toContain(`${PHOENIX_API}/v1/markets/stats/latest`);
    expect(calls).toContain(`${PHOENIX_API}/v1/market/CRWV/next-market-calendar-transition`);
    expect(calls.length).toBe(5);

    t += 59_000;
    expect((await src.get()).origin).toBe("cache");
    expect(calls.length).toBe(5);

    t += 2_000;
    expect((await src.get()).origin).toBe("live");
    expect(calls.length).toBe(10);
  });

  test("serves the last good prices when Phoenix fails after the TTL, without the old dated note", async () => {
    let t = SAMPLE_NOW;
    const fail = { value: false };
    const src = createComputeChainSource({ fetch: fakeFetch(fail, []), now: () => t });
    const good = await src.get();
    expect(good.data.weekendNote).toContain("Mon Dec 7, 01:00 UTC");
    fail.value = true;
    t = TUE_NOON_NY;
    const r = await src.get();
    expect(r.origin).toBe("stale");
    expect(r.error).toContain("network down");
    expect(r.data.markets).toEqual(good.data.markets);
    expect(r.data.marketOpen).toBe(true);
    expect(r.data.weekendNote).toBeUndefined();
  });

  test("after a failure Phoenix is left alone for the backoff, then retried", async () => {
    let t = 0;
    const calls: string[] = [];
    const fail = { value: true };
    const src = createComputeChainSource({ fetch: fakeFetch(fail, calls), now: () => t });
    expect((await src.get()).origin).toBe("fixture");
    expect(calls.length).toBe(5);
    for (let i = 0; i < 10; i++) {
      t += 5_000;
      const r = await src.get();
      expect(r.origin).toBe("fixture");
      expect(r.error).toContain("network down");
    }
    expect(calls.length).toBe(5); // 10 requests inside the backoff: no new Phoenix calls
    fail.value = false;
    t += 11_000; // 61 s after the failure
    expect((await src.get()).origin).toBe("live");
    expect(calls.length).toBe(10);
  });

  test("serves the bundled fixture when Phoenix fails and nothing is cached", async () => {
    const src = createComputeChainSource({ fetch: fakeFetch({ value: true }, []), now: () => SAT_NOON_NY });
    const r = await src.get();
    expect(r.origin).toBe("fixture");
    expect(r.data).toEqual(computeChainFixture(SAT_NOON_NY));
  });

  test("HTTP errors (e.g. 429) also fall back", async () => {
    const f = (async () => new Response('{"error":"rate_limited"}', { status: 429 })) as unknown as typeof fetch;
    const r = await createComputeChainSource({ fetch: f }).get();
    expect(r.origin).toBe("fixture");
    expect(r.error).toContain("429");
  });

  test("failed calendar calls lose Phoenix's label but never add a closed note", async () => {
    const f = (async (input: string | URL | Request) =>
      String(input).endsWith("/stats/latest")
        ? Response.json(STATS)
        : new Response("nope", { status: 500 })) as typeof fetch;
    const r = await createComputeChainSource({ fetch: f, now: () => TUE_NOON_NY }).get();
    expect(r.origin).toBe("live");
    expect(r.data.markets.length).toBe(4);
    expect(r.data.marketOpen).toBe(true);
    expect(r.data.weekendNote).toBeUndefined();
  });

  test("concurrent callers share one refresh", async () => {
    const calls: string[] = [];
    const src = createComputeChainSource({ fetch: fakeFetch({ value: false }, calls) });
    await Promise.all([src.get(), src.get(), src.get()]);
    expect(calls.length).toBe(5);
  });

  test("callers cannot mutate the cache", async () => {
    let t = 0;
    const src = createComputeChainSource({ fetch: fakeFetch({ value: false }, []), now: () => t });
    const a = await src.get();
    a.data.markets[0]!.mark = "1";
    t += 1;
    expect((await src.get()).data.markets[0]!.mark).toBe("132850000");
  });
});

describe.skipIf(!process.env.PHOENIX_LIVE)("live Phoenix (set PHOENIX_LIVE=1)", () => {
  test("the real API still lists the four markets in the expected shape", async () => {
    const r = await createComputeChainSource().get();
    expect(r.origin).toBe("live");
    expect(r.data.markets.map((m) => m.symbol)).toEqual(["NVDA", "AMD", "CRWV", "NBIS"]);
  });

  test("getComputeChain exposes the origin", async () => {
    const { getComputeChain } = await import("../src/phoenix");
    const r = await getComputeChain();
    expect(["live", "cache"]).toContain(r.origin);
    expect(r.data.markets.length).toBe(4);
  });
});
