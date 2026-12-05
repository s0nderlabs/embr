// Live HTTP app on the recorded scenario: routes, CORS, preview validation, SSE resume/resync and
// the faucet's checks (cooldown read from a FaucetUser account) without sending anything.
import { afterAll, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getFaucetUserEncoder } from "@embr/client/src/generated";
import { base58Encode } from "@embr/phoenix";
import { allowedOrigin, checkPreview, clientIp, createLiveApp } from "../src/live/app";
import { EvidenceCache } from "../src/live/evidence";
import { Faucet } from "../src/live/faucet";
import { stamp } from "../src/live/ingest";
import { Relay } from "../src/live/relay";
import type { Rpc } from "../src/live/rpc";
import { AGENT, APPROVAL, NOW, OWNER, POSITION, SERIES, VIEW, scenarioState } from "./live.helpers";

const st = scenarioState();
const relay = new Relay(st, { wsUrl: null, webBase: VIEW.webBase });
const app = createLiveApp({
  st,
  relay,
  faucet: null,
  evidence: new EvidenceCache((async () => new Response("nope", { status: 404 })) as unknown as typeof fetch),
  view: VIEW,
  keepaliveSecs: 1,
  balances: async () => ({ tokens: new Map([["7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC", 100_000_000n]]), lamports: 2_000_000_000n }),
});
const get = (p: string, h: Record<string, string> = {}) => app.request(p, { headers: h });
const post = (p: string, body: unknown) => app.request(p, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("routes", () => {
  test("config, series, quotes, book, positions, intents, approvals", async () => {
    expect((await (await get("/v1/config")).json()).mock).toBe(false);
    const series = await (await get("/v1/series?gpu=dH100")).json();
    expect(series.length).toBe(1);
    expect((await (await get("/v1/series?gpu=H100")).json()).length).toBe(0);
    expect((await get(`/v1/series/${SERIES}`)).status).toBe(200);
    expect((await get("/v1/series/unknown")).status).toBe(404);
    expect((await (await get(`/v1/quotes/${SERIES}`)).json()).longPrice).toBe("4600000");
    expect((await get(`/v1/book/${SERIES}?side=sideways`)).status).toBe(400);
    expect((await (await get(`/v1/trades/${SERIES}?side=long&limit=5`)).json())).toEqual([]);
    expect((await (await get(`/v1/positions?owner=${OWNER}`)).json())[0].address).toBe(POSITION);
    expect((await get("/v1/positions")).status).toBe(400);
    expect((await (await get(`/v1/agent/approvals/${APPROVAL}`)).json()).state).toBe("pending");
    expect((await (await get("/v1/forecasts")).json())).toEqual([]);
    const h = await (await get(`/v1/holdings?owner=${OWNER}`)).json();
    expect(h.tusd).toBe("100000000");
    expect(h.solLamports).toBe("2000000000");
  });

  test("index routes: unknown gpu 404, gpu without a fix 404, demo today 200", async () => {
    expect((await get("/v1/index/X100/today")).status).toBe(404);
    expect((await get("/v1/index/H100/today")).status).toBe(404);
    const t = await (await get("/v1/index/dH100/today")).json();
    expect(t.value).toBe("4700000");
    expect(t.clouds).toEqual([]); // evidence host answered 404: no unverified panel
    expect((await (await get("/v1/index/H100/history")).json()).points.length).toBe(50);
    expect((await (await get("/v1/method/H100")).json()).clouds.length).toBe(6);
    const r = await get("/v1/evidence/H100/2026-12-06");
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://files.embr.s0nderlabs.com/evidence/2026-12-06/H100.json");
  });

  test("stats and status", async () => {
    const s = await (await get("/v1/stats")).json();
    expect(s.excludesOurAddresses).toBe(true);
    expect(s.positions).toBe(1);
    const status = await (await get("/status")).json();
    expect(status.lastFix.dH100.day).toBe(20731);
  });
});

describe("preview validation (UI nit 1) and too-big previews (nit 2)", () => {
  test("malformed bodies name the missing field", async () => {
    const r1 = await post("/v1/preview", "{not json");
    expect(r1.status).toBe(400);
    const r2 = await post("/v1/preview", { kind: "trade", series: SERIES, side: "long", action: "buy" });
    expect(r2.status).toBe(400);
    expect((await r2.json()).message).toBe("missing field: q");
    const r3 = await post("/v1/preview", { series: SERIES });
    expect((await r3.json()).message).toBe("missing field: kind");
    const r4 = await post("/v1/preview", { kind: "intent", series: SERIES, side: "long", q: "4000000", maxPrice: "4650000" });
    expect((await r4.json()).message).toBe("missing field: expiry");
    expect(checkPreview({ kind: "trade", series: "x", side: "long", action: "buy", q: "1.5" })).toEqual({ ok: false, message: "q must be a decimal integer string (base units)" });
  });

  test("a too-big trade returns maxFillable-sized money fields", async () => {
    const p = await (await post("/v1/preview", { kind: "trade", series: SERIES, side: "long", action: "buy", q: "1000000000000" })).json();
    expect(p.ok).toBe(false);
    expect(p.cost).toBe("27600000");
    const ok = await (await post("/v1/preview", { kind: "trade", series: SERIES, side: "long", action: "buy", q: "4000000", daily: true })).json();
    expect(ok.ok).toBe(true);
    const ex = await (await post("/v1/preview", { kind: "exit", position: POSITION, owner: OWNER })).json();
    expect(ex.error).toBe("NotEnoughLiquidity"); // the real market has no bids
  });
});

describe("CORS and client IP", () => {
  test("allow list", () => {
    expect(allowedOrigin("https://embr.s0nderlabs.com")).toBe("https://embr.s0nderlabs.com");
    expect(allowedOrigin("https://smoke.embr.s0nderlabs.com")).toBe("https://smoke.embr.s0nderlabs.com");
    expect(allowedOrigin("https://embr.s0nderlabs.workers.dev")).toBe("https://embr.s0nderlabs.workers.dev");
    expect(allowedOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(allowedOrigin("https://evil.example.com")).toBeNull();
    expect(allowedOrigin("http://embr.s0nderlabs.com")).toBeNull();
    expect(allowedOrigin("https://embr.s0nderlabs.com.evil.io")).toBeNull();
  });

  test("preflight echoes only allowed origins", async () => {
    const ok = await app.request("/v1/config", { headers: { origin: "https://embr.s0nderlabs.com" } });
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://embr.s0nderlabs.com");
    const bad = await app.request("/v1/config", { headers: { origin: "https://evil.example.com" } });
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("client ip is the last X-Forwarded-For hop (Caddy's)", () => {
    expect(clientIp((n) => (n === "x-forwarded-for" ? "1.1.1.1, 9.9.9.9" : undefined))).toBe("9.9.9.9");
    expect(clientIp(() => undefined)).toBe("unknown");
  });
});

async function readUntil(res: Response, needle: string, ms = 3000): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = "";
  const end = Date.now() + ms;
  while (Date.now() < end && !text.includes(needle)) {
    const r = await Promise.race([reader.read(), new Promise<{ done: true; value: undefined }>((ok) => setTimeout(() => ok({ done: true, value: undefined }), end - Date.now()))]);
    if (r.done) break;
    text += dec.decode(r.value);
  }
  await reader.cancel();
  return text;
}

describe("SSE", () => {
  relay.push(stamp({ signature: "SA", slot: 5, ts: NOW }, [{ type: "fix_carried", gpu: "dH100", day: 1, value: "1" }]));
  relay.push(stamp({ signature: "SB", slot: 6, ts: NOW }, [{ type: "claimed", series: SERIES, position: POSITION, payee: OWNER, amount: "5", owedTotal: "5" }]));

  test("resume with ?since replays newer events for the wallet", async () => {
    const res = await get(`/v1/stream?since=5:SA:0&wallet=${OWNER}`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await readUntil(res, "claimed");
    expect(text).toContain("retry: 3000");
    expect(text).toContain("id: 6:SB:0");
    expect(text).not.toContain("5:SA:0\ndata");
  });

  test("Last-Event-ID wins over ?since; unknown ids get a resync first", async () => {
    const text = await readUntil(await get("/v1/stream?since=5:SA:0", { "last-event-id": "999:gone:0" }), "resync");
    expect(text).toContain('"type":"resync"');
  });

  test("keepalive comment", async () => {
    const text = await readUntil(await get("/v1/stream"), ": ping", 2500);
    expect(text).toContain(": ping");
  });

  test("live push reaches a connected client", async () => {
    const res = await get("/v1/stream");
    setTimeout(() => relay.push(stamp({ signature: "SC", slot: 7, ts: NOW }, [{ type: "fix_carried", gpu: "dH100", day: 2, value: "2" }])), 100);
    const text = await readUntil(res, "7:SC:0");
    expect(text).toContain("id: 7:SC:0");
  });
});

describe("faucet checks (no transaction is sent)", () => {
  const dir = mkdtempSync(join(tmpdir(), "embr-faucet-test-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  // a throwaway ed25519 key in the 64-byte Solana layout (secret seed | public key)
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const d = Buffer.from(privateKey.export({ format: "jwk" }).d!, "base64url");
  const x = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  const keyPath = join(dir, "faucet.json");
  writeFileSync(keyPath, JSON.stringify([...d, ...x]));
  const operator = base58Encode(new Uint8Array(x));

  test("bad wallet 400, cooldown 429 from the FaucetUser account, IP limit 429", async () => {
    const fst = scenarioState();
    fst.snap.config = { ...fst.snap.config!, faucetOperators: [operator] };
    const next = NOW + 5000;
    const fu = new Uint8Array(getFaucetUserEncoder().encode({ nextDripTs: BigInt(next), total: 1n, bump: 255, reserved: new Uint8Array(64) }));
    const rpc = { getAccount: async (a: string) => ({ pubkey: a, data: fu, owner: "x", lamports: 1n }) } as unknown as Rpc;
    const f = new Faucet(fst, rpc, { keyPath, perIpPerHour: 1, turnstileSecret: null });
    await f.init();
    expect(f.operator).toBe(operator);
    expect((await f.drip({ wallet: "nope" }, "1.2.3.4")).status).toBe(400);
    const r = await f.drip({ wallet: OWNER }, "1.2.3.4");
    expect(r.status).toBe(429);
    expect(r.body).toEqual({ error: "FaucetCooldown", retryAt: next });
    // second wallet with no FaucetUser account: the IP limit (1/h) is the next gate
    const rpc2 = { getAccount: async () => null } as unknown as Rpc;
    const f2 = new Faucet(fst, rpc2, { keyPath, perIpPerHour: 0, turnstileSecret: null });
    await f2.init();
    const r2 = await f2.drip({ wallet: OWNER }, "1.2.3.4");
    expect(r2.status).toBe(429);
    expect((r2.body as { error: string }).error).toBe("RateLimited");
    // the global hourly cap bounds how fast the operator's SOL can drain
    const f3 = new Faucet(fst, rpc2, { keyPath, perIpPerHour: 5, globalPerHour: 0, turnstileSecret: null });
    await f3.init();
    const r3 = await f3.drip({ wallet: OWNER }, "5.6.7.8");
    expect(r3.status).toBe(429);
    expect((r3.body as { message: string }).message).toBe("the faucet is busy, try again later");
  });

  test("caps are reserved before the send and given back when no drip happened", async () => {
    const fst = scenarioState();
    fst.snap.config = { ...fst.snap.config!, faucetOperators: [operator] };
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const rpc = {
      getAccount: async () => null,
      getLatestBlockhash: async () => {
        await gate;
        throw new Error("rpc down");
      },
    } as unknown as Rpc;
    const f = new Faucet(fst, rpc, { keyPath, perIpPerHour: 1, globalPerHour: 1, turnstileSecret: null });
    await f.init();
    // two concurrent requests from different IPs: only one passes the global cap of 1
    const a = f.drip({ wallet: OWNER }, "1.1.1.1");
    await new Promise((r) => setTimeout(r, 10));
    const b = await f.drip({ wallet: AGENT }, "2.2.2.2");
    expect(b.status).toBe(429);
    expect((b.body as { message: string }).message).toBe("the faucet is busy, try again later");
    release();
    expect((await a).status).toBe(500);
    // the failed send refunded both the global slot and 1.1.1.1's hourly slot
    const c = await f.drip({ wallet: OWNER }, "1.1.1.1");
    expect(c.status).toBe(500);
  });

  test("turnstile on: a missing token is 403", async () => {
    const fst = scenarioState();
    fst.snap.config = { ...fst.snap.config!, faucetOperators: [operator] };
    const f = new Faucet(fst, { getAccount: async () => null } as unknown as Rpc, { keyPath, perIpPerHour: 5, turnstileSecret: "secret", fetch: (async () => Response.json({ success: false })) as unknown as typeof fetch });
    await f.init();
    expect((await f.drip({ wallet: OWNER }, "1.2.3.4")).status).toBe(403);
  });

  test("a key that is not an on-chain operator is refused before anything is sent", async () => {
    const f = new Faucet(scenarioState(), { getAccount: async () => null } as unknown as Rpc, { keyPath, perIpPerHour: 5, turnstileSecret: null });
    await f.init();
    const r = await f.drip({ wallet: OWNER }, "1.2.3.4");
    expect(r.status).toBe(503);
  });
});
