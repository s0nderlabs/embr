// POST /v1/agent/pair: proxy to the agent server with the shared secret, body shape checks, per-IP
// limit, 503 without a secret; and POST /v1/preview with maxPrice / minPrice.
import { describe, expect, test } from "bun:test";
import { createAgentPair } from "../src/live/agentpair";
import { checkPreview, createLiveApp } from "../src/live/app";
import { EvidenceCache } from "../src/live/evidence";
import { Relay } from "../src/live/relay";
import { OWNER, SERIES, VIEW, scenarioState } from "./live.helpers";

const SIG = "3".repeat(88);
const TS = 1_800_000_000;
const MCP = "https://api.embr.s0nderlabs.com/mcp/tok_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG";

function appWith(agentPair: Parameters<typeof createLiveApp>[0]["agentPair"]) {
  const st = scenarioState();
  return createLiveApp({
    st,
    relay: new Relay(st, { wsUrl: null, webBase: VIEW.webBase }),
    faucet: null,
    evidence: new EvidenceCache((async () => new Response("nope", { status: 404 })) as unknown as typeof fetch),
    view: VIEW,
    agentPair,
    balances: async () => ({ tokens: new Map([["7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC", 100_000_000n]]), lamports: 2_000_000_000n }),
  });
}
const post = (app: ReturnType<typeof appWith>, p: string, body: unknown, h: Record<string, string> = {}) =>
  app.request(p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });

/** A fake agent server: records what it got, answers with `answer`. */
function fakeAgent(answer: (body: any) => { status: number; body: unknown } = () => ({ status: 200, body: { agentPubkey: OWNER, pairingId: "pair_abc", mcpUrl: MCP, extra: "dropped" } })) {
  const calls: { url: string; headers: Headers; body: any }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, headers: new Headers(init.headers), body });
    const a = answer(body);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { calls, f };
}

describe("POST /v1/agent/pair", () => {
  test("forwards {owner, ts, signature} with the secret and returns {agentPubkey, pairingId, mcpUrl}", async () => {
    const ag = fakeAgent();
    const app = appWith(createAgentPair({ url: "http://127.0.0.1:8790/", secret: "s3cret-s3cret-s3cret", fetch: ag.f }));
    const r = await post(app, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG, junk: 1 });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ agentPubkey: OWNER, pairingId: "pair_abc", mcpUrl: MCP });
    expect(ag.calls.length).toBe(1);
    expect(ag.calls[0]!.url).toBe("http://127.0.0.1:8790/internal/pair");
    expect(ag.calls[0]!.headers.get("x-embr-pair-secret")).toBe("s3cret-s3cret-s3cret");
    expect(ag.calls[0]!.body).toEqual({ owner: OWNER, ts: TS, signature: SIG });
  });

  test("no secret configured -> 503, nothing forwarded", async () => {
    const ag = fakeAgent();
    const app = appWith(createAgentPair({ url: "http://127.0.0.1:8790", secret: null, fetch: ag.f }));
    expect((await post(app, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG })).status).toBe(503);
    expect((await post(appWith(null), "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG })).status).toBe(503);
    expect(ag.calls.length).toBe(0);
  });

  test("bad bodies -> 400 before anything is forwarded", async () => {
    const ag = fakeAgent();
    const app = appWith(createAgentPair({ url: "http://a", secret: "s3cret-s3cret-s3cret", fetch: ag.f }));
    for (const b of [{ owner: OWNER }, { owner: "nope", ts: TS, signature: SIG }, { owner: OWNER, ts: "1", signature: SIG }, { owner: OWNER, ts: TS, signature: "0x12" }]) {
      expect((await post(app, "/v1/agent/pair", b)).status).toBe(400);
    }
    expect(ag.calls.length).toBe(0);
  });

  test("agent refusals map through: 401 bad signature, 429 cap; 403 / 5xx / unreachable -> 503", async () => {
    let next = { status: 401, body: { error: "BadRequest", message: "signature does not match the owner and the pairing message" } };
    const ag = fakeAgent(() => next);
    const app = appWith(createAgentPair({ url: "http://a", secret: "s3cret-s3cret-s3cret", perIpPerHour: 100, fetch: ag.f }));
    const r1 = await post(app, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG });
    expect(r1.status).toBe(401);
    expect((await r1.json()).message).toContain("signature");
    next = { status: 429, body: { error: "RateLimited", message: "too many" } };
    expect((await post(app, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG })).status).toBe(429);
    next = { status: 403, body: { error: "BadRequest", message: "bad pair secret" } };
    const r3 = await post(app, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG });
    expect(r3.status).toBe(503);
    expect(JSON.stringify(await r3.json())).not.toContain("secret");
    const down = appWith(createAgentPair({ url: "http://a", secret: "s3cret-s3cret-s3cret", fetch: (async () => { throw new TypeError("ECONNREFUSED"); }) as unknown as typeof fetch }));
    expect((await post(down, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG })).status).toBe(503);
  });

  test("per-IP limit (client IP = the last X-Forwarded-For hop, set by Caddy)", async () => {
    const ag = fakeAgent();
    let t = TS;
    const app = appWith(createAgentPair({ url: "http://a", secret: "s3cret-s3cret-s3cret", perIpPerHour: 2, fetch: ag.f, now: () => t }));
    const from = (ip: string) => post(app, "/v1/agent/pair", { owner: OWNER, ts: TS, signature: SIG }, { "x-forwarded-for": ip });
    expect((await from("1.1.1.1")).status).toBe(200);
    expect((await from("1.1.1.1")).status).toBe(200);
    const r = await from("1.1.1.1");
    expect(r.status).toBe(429);
    expect((await r.json()).retryAt).toBe(TS + 3600);
    expect((await from("2.2.2.2")).status).toBe(200);
    t += 3601;
    expect((await from("1.1.1.1")).status).toBe(200);
    expect(ag.calls.length).toBe(4);
  });
});

describe("POST /v1/preview price limits", () => {
  const app = appWith(null);
  const trade = (x: Record<string, unknown>) => post(app, "/v1/preview", { kind: "trade", series: SERIES, side: "long", q: "1000000", ...x });

  test("maxPrice on a buy: under the book -> SlippageTooHigh, at or above -> ok", async () => {
    const free = await (await trade({ action: "buy" })).json();
    expect(free.ok).toBe(true);
    const tight = await (await trade({ action: "buy", maxPrice: "1000000" })).json();
    expect(tight.ok).toBe(false);
    expect(tight.error).toBe("SlippageTooHigh");
    const loose = await (await trade({ action: "buy", maxPrice: free.worstPrice })).json();
    expect(loose.ok).toBe(true);
    expect(loose.cost).toBe(free.cost);
  });

  test("minPrice on a sell is passed as the limit", async () => {
    // the scenario's Long book has no bids: the limit cannot make it fill, but it must be accepted
    const r = await trade({ action: "sell", minPrice: "4000000" });
    expect(r.status).toBe(200);
    expect((await r.json()).ok).toBe(false);
  });

  test("the wrong limit for the action, or a malformed one, is a 400", async () => {
    expect((await trade({ action: "buy", minPrice: "1" })).status).toBe(400);
    expect((await (await trade({ action: "sell", maxPrice: "1" })).json()).message).toBe("maxPrice applies to buys; a sell takes minPrice");
    expect((await (await trade({ action: "buy", maxPrice: "4.6" })).json()).message).toBe("maxPrice must be a decimal integer string (micro-dollars)");
    expect(checkPreview({ kind: "trade", series: SERIES, side: "long", action: "buy", q: "1000000", maxPrice: 4_600_000 })).toMatchObject({ ok: true, req: { maxPrice: "4600000" } });
  });
});
