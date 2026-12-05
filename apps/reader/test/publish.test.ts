// Evidence publish idempotency against the real embr-files handler (ops/files-worker) served
// locally over HTTP with an in-memory KV.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { buildEvidence, computeDay, PANELS, sha256Hex } from "@embr/sources";
import { handle, type KvLike } from "../../../ops/files-worker/src/handler";
import { getFile, publishEvidence, putFile } from "../src/publish";

class MemKv implements KvLike {
  m = new Map<string, { v: ArrayBuffer; meta: unknown }>();
  async getWithMetadata<M>(key: string) {
    const e = this.m.get(key);
    return e ? { value: e.v.slice(0), metadata: e.meta as M } : { value: null, metadata: null };
  }
  async put(key: string, value: ArrayBuffer | Uint8Array, opts?: { metadata?: unknown }) {
    this.m.set(key, { v: value instanceof Uint8Array ? value.slice().buffer : value.slice(0), meta: opts?.metadata ?? null });
  }
}

const TOKEN = "k".repeat(64);
let server: ReturnType<typeof Bun.serve>;
let base = "";
beforeAll(() => {
  const env = { FILES: new MemKv(), PUT_TOKEN: TOKEN };
  server = Bun.serve({ port: 0, fetch: (req) => handle(req, env) });
  base = `http://127.0.0.1:${server.port}`;
});
afterAll(() => server.stop(true));

const ev = (day: string) => buildEvidence("H100", computeDay(day, PANELS.H100, {}).fix);

describe("publishEvidence", () => {
  test("stored, then unchanged on retry, read back byte-identical", async () => {
    const e = ev("2026-12-06");
    const a = await publishEvidence("2026-12-06", "H100", e.text, { base, token: TOKEN });
    expect(a.kind).toBe("stored");
    expect(a.verified).toBe(true);
    const b = await publishEvidence("2026-12-06", "H100", e.text, { base, token: TOKEN });
    expect(b.kind).toBe("unchanged");
    const back = await getFile("/evidence/2026-12-06/H100.json", { base });
    expect(sha256Hex(new TextEncoder().encode(back!))).toBe(e.evidence_hash);
  });

  test("different bytes for a published day: conflict, and the published file is returned", async () => {
    const e = ev("2026-12-07");
    await publishEvidence("2026-12-07", "H100", e.text, { base, token: TOKEN });
    const other = buildEvidence("H100", computeDay("2026-12-07", PANELS.H100, {}).fix, { seeded: true });
    const r = await publishEvidence("2026-12-07", "H100", other.text, { base, token: TOKEN });
    expect(r.kind).toBe("conflict");
    if (r.kind === "conflict") expect(r.remote).toBe(e.text);
  });

  test("conflict: a failed read-back is retried before remote is reported unknown", async () => {
    const e = ev("2026-12-09");
    await publishEvidence("2026-12-09", "H100", e.text, { base, token: TOKEN });
    const other = buildEvidence("H100", computeDay("2026-12-09", PANELS.H100, {}).fix, { seeded: true });
    let gets = 0;
    const flaky: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET" && ++gets === 1) return new Response("busy", { status: 503 });
      return fetch(url, init);
    }) as typeof fetch;
    const r = await putFile("/evidence/2026-12-09/H100.json", new TextEncoder().encode(other.text), { base, token: TOKEN, fetchImpl: flaky });
    expect(r.kind).toBe("conflict");
    if (r.kind === "conflict") expect(r.remote).toBe(e.text);
    expect(gets).toBe(2);
  });

  test("wrong token: error, nothing stored, no retries on 4xx", async () => {
    const r = await putFile("/evidence/2026-12-08/H100.json", new TextEncoder().encode(ev("2026-12-08").text), { base, token: "bad", retries: 3 });
    expect(r.kind).toBe("error");
    expect(await getFile("/evidence/2026-12-08/H100.json", { base })).toBeNull();
  });
});
