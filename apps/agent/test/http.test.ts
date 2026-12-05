// The HTTP front with a real MCP client (official SDK, Streamable HTTP) against recorded devnet data.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPair, getAddressFromPublicKey, getBase58Decoder, signBytes } from "@solana/kit";
import { createHandler, isLoopback, secretOk, tokenOf } from "../src/http";
import { PairingStore } from "../src/pairings";
import { agentPairMessage } from "../src/proof";
import { ctxOf, FX } from "./helpers";

const SECRET = "test-secret-0123456789";
let dir: string;
let server: ReturnType<typeof Bun.serve>;
let store: PairingStore;
let peer = "127.0.0.1";
let base: string;
let owner: string;
let ownerKey: CryptoKey;
const nowSecs = () => Math.floor(Date.now() / 1000);
// ed25519 is deterministic: same owner + same ts = same signature (accepted once), so default
// proofs step ts back one second each
let back = 0;

/** {owner, ts, signature} signed by `key` the way a wallet's signMessage does. */
async function proof(key: CryptoKey, who: string, ts = nowSecs() - 10 - back++, msg = agentPairMessage(who, ts)) {
  const sig = await signBytes(key, new TextEncoder().encode(msg));
  return { owner: who, ts, signature: getBase58Decoder().decode(sig) };
}

beforeAll(async () => {
  const kp = await generateKeyPair();
  ownerKey = kp.privateKey;
  owner = await getAddressFromPublicKey(kp.publicKey);
  dir = mkdtempSync(join(tmpdir(), "embr-agent-http-"));
  store = new PairingStore({ stateDir: join(dir, "s"), keysDir: join(dir, "k"), mcpPublicUrl: "PUBLIC/mcp", maxPerOwner: 10, maxPerHour: 100, isFunded: async (_o, a) => a.map(() => false) });
  const handler = createHandler({
    store,
    pairSecret: SECRET,
    // every pairing talks to the recorded devnet owner + agent
    contextFor: () => ctxOf(),
  });
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => handler(req, () => peer) });
  base = `http://127.0.0.1:${server.port}`;
});
afterAll(() => {
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

const pair = async (headers: Record<string, string>, body?: unknown) =>
  fetch(`${base}/internal/pair`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body ?? (await proof(ownerKey, owner))) });

describe("pairing endpoint fails closed", () => {
  test("no secret configured -> the server refuses to start", () => {
    expect(() => createHandler({ store, pairSecret: "", contextFor: () => ctxOf() })).toThrow(/EMBR_AGENT_PAIR_SECRET/);
    expect(() => createHandler({ store, pairSecret: "short", contextFor: () => ctxOf() })).toThrow(/EMBR_AGENT_PAIR_SECRET/);
  });
  test("secret compare is exact", () => {
    expect(secretOk(SECRET, SECRET)).toBe(true);
    expect(secretOk(`${SECRET}x`, SECRET)).toBe(false);
    expect(secretOk("", SECRET)).toBe(false);
    expect(secretOk(SECRET, "")).toBe(false);
    expect(secretOk(null, SECRET)).toBe(false);
  });
  test("no secret header -> 403", async () => expect((await pair({})).status).toBe(403));
  test("wrong secret -> 403", async () => expect((await pair({ "x-embr-pair-secret": "nope" })).status).toBe(403));
  test("non-loopback peer -> 403 even with the secret", async () => {
    peer = "203.0.113.9";
    try {
      expect((await pair({ "x-embr-pair-secret": SECRET })).status).toBe(403);
    } finally {
      peer = "127.0.0.1";
    }
  });
  test("X-Forwarded-For cannot fake loopback", async () => {
    peer = "203.0.113.9";
    try {
      expect((await pair({ "x-embr-pair-secret": SECRET, "x-forwarded-for": "127.0.0.1" })).status).toBe(403);
    } finally {
      peer = "127.0.0.1";
    }
  });
  test("no peer address known (and no X-Forwarded-For trust) -> 403", async () => {
    const h = createHandler({ store, pairSecret: SECRET, contextFor: () => ctxOf() });
    const req = new Request("http://x/internal/pair", { method: "POST", headers: { "x-embr-pair-secret": SECRET, "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1" }, body: JSON.stringify(await proof(ownerKey, owner)) });
    expect((await h(req)).status).toBe(403);
  });
  test("loopback + secret -> {agentPubkey, pairingId, mcpUrl}", async () => {
    const r = await pair({ "x-embr-pair-secret": SECRET });
    expect(r.status).toBe(200);
    const j = (await r.json()) as any;
    expect(j.agentPubkey).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    expect(j.pairingId).toMatch(/^pair_/);
    expect(j.mcpUrl).toMatch(/^PUBLIC\/mcp\/[A-Za-z0-9_-]{40,}$/);
  });
  test("bad owner -> 400", async () => expect((await pair({ "x-embr-pair-secret": SECRET }, { ...(await proof(ownerKey, owner)), owner: "not-an-address" })).status).toBe(400));
  test("missing signature -> 400", async () => expect((await pair({ "x-embr-pair-secret": SECRET }, { owner, ts: nowSecs() })).status).toBe(400));
  test("signed by someone else -> 401 (nobody can pair for a wallet they do not hold)", async () => {
    const other = await generateKeyPair();
    const r = await pair({ "x-embr-pair-secret": SECRET }, await proof(other.privateKey, owner));
    expect(r.status).toBe(401);
    expect(store.ofOwner(owner).length).toBe(1);
  });
  test("wrong message -> 401", async () => {
    const ts = nowSecs();
    expect((await pair({ "x-embr-pair-secret": SECRET }, await proof(ownerKey, owner, ts, `embr agent pairing\nowner: ${owner}\nts: ${ts + 1}`))).status).toBe(401);
  });
  test("stale or future ts -> 401", async () => {
    expect((await pair({ "x-embr-pair-secret": SECRET }, await proof(ownerKey, owner, nowSecs() - 301))).status).toBe(401);
    expect((await pair({ "x-embr-pair-secret": SECRET }, await proof(ownerKey, owner, nowSecs() + 301))).status).toBe(401);
  });
  test("a signature is accepted once", async () => {
    const p = await proof(ownerKey, owner, nowSecs() - 5);
    expect((await pair({ "x-embr-pair-secret": SECRET }, p)).status).toBe(200);
    expect((await pair({ "x-embr-pair-secret": SECRET }, p)).status).toBe(401);
  });
});

describe("MCP over Streamable HTTP", () => {
  test("unknown token -> 401", async () => {
    const r = await fetch(`${base}/mcp/${"x".repeat(43)}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(401);
  });

  test("a paired connector lists the five tools and answers get_price / get_markets / my_pocket", async () => {
    const j = (await (await pair({ "x-embr-pair-secret": SECRET })).json()) as any;
    const token = j.mcpUrl.split("/").pop();
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${token}`)));
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual(["get_markets", "get_price", "list_positions", "my_pocket", "trade"]);
    const text = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { r, j: JSON.parse((r.content as { text: string }[])[0]!.text) };
    };
    const p = await text("get_price", { gpu: "dH100" });
    expect(p.j.ok).toBe(true);
    expect(p.j.today.price_micro).toBe((FX.api["GET /v1/index/dH100/today"]!.body as any).value);
    const m = await text("get_markets", { gpu: "dH100" });
    expect(m.j.markets[0].series).toBe(FX.series);
    const k = await text("my_pocket");
    expect(k.j.pocket.cap_per_trade_usd).toBe("5.00");
    // read-only context (no executor): trade refuses with isError
    const t = await text("trade", { series: FX.series, side: "long", q: "0.1", daily: false });
    expect(t.r.isError).toBe(true);
    expect(t.j.error).toBe("NotLive");
    // schema validation: unknown gpu is rejected by the SDK
    const bad = await client.callTool({ name: "get_price", arguments: { gpu: "A100" } });
    expect(bad.isError).toBe(true);
    await client.close();
  });

  test("token in the query string and as a bearer header", () => {
    expect(tokenOf(new Request("http://x/mcp?token=abc"), new URL("http://x/mcp?token=abc"))).toBe("abc");
    const r = new Request("http://x/mcp", { headers: { authorization: "Bearer tok123" } });
    expect(tokenOf(r, new URL(r.url))).toBe("tok123");
    expect(tokenOf(new Request("http://x/mcp/short"), new URL("http://x/mcp/short"))).toBeNull();
  });
});

test("isLoopback", () => {
  expect(isLoopback("127.0.0.1")).toBe(true);
  expect(isLoopback("::1")).toBe(true);
  expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
  expect(isLoopback("10.0.0.1")).toBe(false);
  expect(isLoopback(null)).toBe(false);
});
