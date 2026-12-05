import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayOfTs, sha256Hex } from "@embr/sources";
import { runHour } from "../src/hourly";
import { Store } from "../src/store";

const dir = mkdtempSync(join(tmpdir(), "embr-hourly-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const verda = readFileSync(join(import.meta.dir, "../../../packages/sources/test/fixtures/verda.json"), "utf8");

describe("runHour", () => {
  test("one line per cloud, sha256 of the body, no body stored, heartbeat written", async () => {
    const store = new Store(dir);
    const fakeFetch = (async (url: string) =>
      url.includes("verda") ? new Response(verda, { status: 200 }) : new Response("down", { status: 503 })) as unknown as typeof fetch;
    const t = 1_796_000_000;
    const lines = await runHour(store, { fetchImpl: fakeFetch, now: () => t, retries: 0 });
    expect(lines.length).toBe(6);
    const v = lines.find((l) => l.cloud === "verda")!;
    expect(v.sha256).toBe(sha256Hex(new TextEncoder().encode(verda)));
    expect(v.results.H100.state).toBe("OK");
    const n = lines.find((l) => l.cloud === "nebius")!;
    expect(n.error).toContain("503");
    expect(n.results.H100.state).toBe("FETCH_FAILED");
    const stored = readFileSync(store.dayFile(dayOfTs(t)), "utf8");
    expect(stored.split("\n").filter(Boolean).length).toBe(6);
    expect(stored).not.toContain("instance_type"); // raw page body never stored
    expect(existsSync(join(dir, "heartbeat.json"))).toBe(true);
    expect(store.hasHour(dayOfTs(t), Math.floor(t / 3600) * 3600, "verda")).toBe(true);
  });
});
