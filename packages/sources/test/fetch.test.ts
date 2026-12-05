import { describe, expect, test } from "bun:test";
import { USER_AGENT } from "../src/clouds";
import { fetchPage, hourReading, readPage } from "../src/fetch";
import { sha256Hex } from "../src/hash";
import { fixture } from "./helpers";

function fakeFetch(script: Array<() => Response | Promise<Response>>) {
  const calls: { url: string; ua: string | null }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), ua: new Headers(init?.headers).get("user-agent") });
    const step = script[Math.min(calls.length - 1, script.length - 1)]!;
    return step();
  }) as typeof fetch;
  return { impl, calls };
}

describe("fetch layer", () => {
  test("one GET with the honest user agent; sha256 of the exact bytes; fetchedAt recorded", async () => {
    const body = fixture("verda.json");
    const f = fakeFetch([() => new Response(body, { status: 200 })]);
    const p = await fetchPage("verda", { fetchImpl: f.impl, now: () => 1_796_500_000 });
    expect(f.calls.length).toBe(1);
    expect(f.calls[0]!.url).toBe("https://api.verda.com/v1/instance-types");
    expect(f.calls[0]!.ua).toBe(USER_AGENT);
    expect(USER_AGENT).toBe("embr-reader/0.1 (+https://embr.s0nderlabs.com)");
    expect(p.sha256).toBe(sha256Hex(new TextEncoder().encode(body)));
    expect(p.bytes).toBe(new TextEncoder().encode(body).byteLength);
    expect(p.fetched_at).toBe(1_796_500_000);
    expect(p.error).toBeNull();
    const r = readPage(p);
    expect(r.H100.value_u).toBe(5_560_000);
    expect(hourReading(p, r, "H100")).toEqual({
      fetched_at: 1_796_500_000,
      url: "https://api.verda.com/v1/instance-types",
      sha256: p.sha256,
      parser: "verda/1",
      state: "OK",
      value_u: 5_560_000,
    });
  });

  test("retries exactly once after a failure", async () => {
    const f = fakeFetch([() => new Response("busy", { status: 503 }), () => new Response(fixture("verda.json"), { status: 200 })]);
    const p = await fetchPage("verda", { fetchImpl: f.impl, retryDelayMs: 1 });
    expect(f.calls.length).toBe(2);
    expect(p.error).toBeNull();
    expect(readPage(p).H100.state).toBe("OK");
  });

  test("two failures: FETCH_FAILED for every GPU, no third try", async () => {
    const f = fakeFetch([
      () => {
        throw new Error("ECONNRESET");
      },
    ]);
    const p = await fetchPage("nebius", { fetchImpl: f.impl, retryDelayMs: 1 });
    expect(f.calls.length).toBe(2);
    expect(p.error).toContain("ECONNRESET");
    expect(p.body).toBeNull();
    const r = readPage(p);
    expect([r.H100.state, r.H200.state, r.B200.state]).toEqual(["FETCH_FAILED", "FETCH_FAILED", "FETCH_FAILED"]);
  });

  test("timeout aborts the request", async () => {
    const impl = ((_u: string, init?: RequestInit) =>
      new Promise<Response>((_ok, bad) => {
        init?.signal?.addEventListener("abort", () => bad(new Error("aborted")));
      })) as unknown as typeof fetch;
    const p = await fetchPage("civo", { fetchImpl: impl, timeoutMs: 30, retries: 0 });
    expect(p.error).toContain("timeout");
    expect(readPage(p).H100.state).toBe("FETCH_FAILED");
  });

  test("a 200 parking page is a fetch failure via the parser gate", async () => {
    const parking = "<!doctype html><html><head><title>Cloudflare Registrar</title></head><body>parked</body></html>";
    const f = fakeFetch([() => new Response(parking, { status: 200 })]);
    const p = await fetchPage("verda", { fetchImpl: f.impl });
    expect(p.error).toBeNull();
    expect(readPage(p).H100.state).toBe("FETCH_FAILED");
  });
});
