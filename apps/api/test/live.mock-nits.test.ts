// The two UI-reported mock nits (Dec 5), fixed in apps/api/src/mock and checked here:
// (1) a malformed POST /v1/preview is a 400 naming the missing field, not a raw JS error;
// (2) an ok:false trade preview carries money fields for maxFillable, never huge numbers.
import { describe, expect, test } from "bun:test";
import { createMockApp } from "../src/mock/app";
import { FIXTURE_NOW, MockEngine } from "../src/mock/engine";

const engine = new MockEngine({ frozenNow: FIXTURE_NOW });
const app = createMockApp(engine);
const post = (body: unknown) => app.request("/v1/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("mock preview nits", () => {
  test("missing fields are named", async () => {
    const demo = engine.seriesList("dH100")[0]!;
    const r = await post({ kind: "trade", series: demo.address, side: "long", action: "buy" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "BadRequest", message: "missing field: q" });
    const r2 = await post({ kind: "exit" });
    expect((await r2.json()).message).toBe("missing field: position");
    const r3 = await post({});
    expect((await r3.json()).message).toBe("missing field: kind");
  });

  test("too big: cost is what the book can fill", async () => {
    const demo = engine.seriesList("dH100")[0]!;
    const p = await (await post({ kind: "trade", series: demo.address, side: "long", action: "buy", q: "5000000000" })).json();
    expect(p.ok).toBe(false);
    expect(p.error).toBe("NotEnoughLiquidity");
    const fill = BigInt(p.maxFillable);
    expect(fill).toBeLessThan(5_000_000_000n);
    // cost <= maxFillable at the worst price touched, so never sized for the full 5,000 tokens
    expect(BigInt(p.cost)).toBeLessThanOrEqual((fill * BigInt(p.worstPrice)) / 1_000_000n + 1n);
    expect(BigInt(p.bestCase)).toBeLessThan((fill * BigInt(demo.cap)) / 1_000_000n);
  });
});
