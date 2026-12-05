import { describe, expect, test } from "bun:test";
import { handle, route, type Env, type KvLike } from "../src/handler";

class MemKv implements KvLike {
  m = new Map<string, { v: ArrayBuffer; meta: unknown }>();
  puts = 0;
  async getWithMetadata<M>(key: string): Promise<{ value: ArrayBuffer | null; metadata: M | null }> {
    const e = this.m.get(key);
    return e ? { value: e.v.slice(0), metadata: e.meta as M } : { value: null, metadata: null };
  }
  async put(key: string, value: ArrayBuffer | Uint8Array, opts?: { metadata?: unknown }) {
    this.puts++;
    const v = value instanceof Uint8Array ? value.slice().buffer : value.slice(0);
    this.m.set(key, { v, meta: opts?.metadata ?? null });
  }
}

const TOKEN = "t".repeat(48);
const env = (): Env & { FILES: MemKv } => ({ FILES: new MemKv(), PUT_TOKEN: TOKEN });
const B = "https://files.embr.s0nderlabs.com";
const ev = (day: string, gpu: string, extra = "") =>
  `{"day":"${day}","format":"embr-evidence/1","gpu":"${gpu}","values":[2990000]${extra}}`;
const put = (e: Env, path: string, body: string, tok = TOKEN) =>
  handle(new Request(B + path, { method: "PUT", body, headers: { authorization: `Bearer ${tok}` } }), e);
const get = (e: Env, path: string, h: Record<string, string> = {}) => handle(new Request(B + path, { headers: h }), e);
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");

describe("route", () => {
  test("accepts the published shapes only", () => {
    expect(route("/evidence/2026-12-06/H100.json")?.key).toBe("evidence/2026-12-06/H100.json");
    expect(route("/evidence/demo/dH100-24323/20800.json")?.key).toBe("evidence/demo/dH100-24323/20800.json");
    expect(route("/method.json")?.kind).toBe("method");
    expect(route("/tokens/H100JAN27L.json")?.kind).toBe("token");
    expect(route("/tokens/logo.png")?.kind).toBe("token");
    for (const p of [
      "/evidence/2026-02-30/H100.json", // impossible date
      "/evidence/2026-12-06/A100.json", // unknown gpu
      "/evidence/2026-12-06/H100.txt",
      "/evidence/../method.json",
      "/tokens/../x.json",
      "/tokens/a.exe",
      "/tokens/.hidden.json",
      "/other",
    ])
      expect(route(p)).toBeNull();
  });
});

describe("evidence publish", () => {
  test("put then get returns the exact bytes with immutable caching and the sha256", async () => {
    const e = env();
    const body = ev("2026-12-06", "H100");
    const r = await put(e, "/evidence/2026-12-06/H100.json", body);
    expect(r.status).toBe(201);
    const g = await get(e, "/evidence/2026-12-06/H100.json");
    expect(g.status).toBe(200);
    expect(await g.text()).toBe(body);
    expect(g.headers.get("content-type")).toBe("application/json");
    expect(g.headers.get("cache-control")).toContain("immutable");
    expect(g.headers.get("x-embr-sha256")).toBe(await sha(body));
    expect(g.headers.get("access-control-allow-origin")).toBe("*");
  });

  test("idempotent: same bytes again is 200 and writes nothing", async () => {
    const e = env();
    const body = ev("2026-12-06", "H200");
    expect((await put(e, "/evidence/2026-12-06/H200.json", body)).status).toBe(201);
    const again = await put(e, "/evidence/2026-12-06/H200.json", body);
    expect(again.status).toBe(200);
    expect(e.FILES.puts).toBe(1);
  });

  test("refuses to overwrite with different bytes", async () => {
    const e = env();
    await put(e, "/evidence/2026-12-06/B200.json", ev("2026-12-06", "B200"));
    const r = await put(e, "/evidence/2026-12-06/B200.json", ev("2026-12-06", "B200", ',"x":1'));
    expect(r.status).toBe(409);
    expect(await (await get(e, "/evidence/2026-12-06/B200.json")).text()).toBe(ev("2026-12-06", "B200"));
  });

  test("evidence must name its own day and gpu and be JSON", async () => {
    const e = env();
    expect((await put(e, "/evidence/2026-12-06/H100.json", ev("2026-12-07", "H100"))).status).toBe(400);
    expect((await put(e, "/evidence/2026-12-06/H100.json", ev("2026-12-06", "H200"))).status).toBe(400);
    expect((await put(e, "/evidence/2026-12-06/H100.json", "not json")).status).toBe(400);
    expect((await put(e, "/evidence/2026-12-06/H100.json", '{"format":"other","day":"2026-12-06","gpu":"H100"}')).status).toBe(400);
    expect(e.FILES.puts).toBe(0);
  });

  test("auth: missing or wrong token is 401", async () => {
    const e = env();
    expect((await put(e, "/evidence/2026-12-06/H100.json", ev("2026-12-06", "H100"), "nope")).status).toBe(401);
    const r = await handle(new Request(B + "/method.json", { method: "PUT", body: "{}" }), e);
    expect(r.status).toBe(401);
    const noSecret = { FILES: new MemKv(), PUT_TOKEN: "" };
    expect((await put(noSecret, "/method.json", "{}", "")).status).toBe(401);
  });

  test("etag / 304 and HEAD", async () => {
    const e = env();
    const body = ev("2026-12-06", "H100");
    await put(e, "/evidence/2026-12-06/H100.json", body);
    const etag = `"${await sha(body)}"`;
    expect((await get(e, "/evidence/2026-12-06/H100.json", { "if-none-match": etag })).status).toBe(304);
    const h = await handle(new Request(B + "/evidence/2026-12-06/H100.json", { method: "HEAD" }), e);
    expect(h.status).toBe(200);
    expect(h.headers.get("content-length")).toBe(String(body.length));
  });
});

describe("method and tokens", () => {
  test("method.json can be replaced, short cache", async () => {
    const e = env();
    expect((await put(e, "/method.json", '{"id":"embr-method/1"}')).status).toBe(201);
    expect((await put(e, "/method.json", '{"id":"embr-method/1","v":2}')).status).toBe(201);
    const g = await get(e, "/method.json");
    expect(await g.text()).toBe('{"id":"embr-method/1","v":2}');
    expect(g.headers.get("cache-control")).toBe("public, max-age=300");
  });
  test("token png keeps its content type", async () => {
    const e = env();
    await put(e, "/tokens/logo.png", "\x89PNG");
    expect((await get(e, "/tokens/logo.png")).headers.get("content-type")).toBe("image/png");
  });
  test("missing file 404, bad method 405", async () => {
    const e = env();
    expect((await get(e, "/evidence/2026-12-06/H100.json")).status).toBe(404);
    expect((await handle(new Request(B + "/method.json", { method: "DELETE" }), e)).status).toBe(405);
  });
});
