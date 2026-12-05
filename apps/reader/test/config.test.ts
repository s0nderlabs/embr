import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gpuIdBytes, loadAddresses, loadConfig, redactUrl } from "../src/config";

const dir = mkdtempSync(join(tmpdir(), "embr-reader-cfg-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("config", () => {
  test("defaults and env", () => {
    const c = loadConfig({});
    expect(c.dataDir).toBe("/var/lib/embr/readings");
    expect(c.filesBase).toBe("https://files.embr.s0nderlabs.com");
    expect(c.dailyAtMin).toBe(30);
    expect(c.standbyAtMin).toBe(90);
    expect(loadConfig({ EMBR_FILES_BASE: "http://x/", EMBR_DATA_DIR: "/d" })).toMatchObject({ filesBase: "http://x", dataDir: "/d" });
  });
  test("gpu ids are ascii, zero padded to 8", () => {
    expect([...gpuIdBytes("H100")]).toEqual([72, 49, 48, 48, 0, 0, 0, 0]);
    expect(() => gpuIdBytes("")).toThrow();
    expect(() => gpuIdBytes("123456789")).toThrow();
  });
  test("reads the ops address book shape (gpus.<id>.address)", () => {
    const f = join(dir, "a.json");
    writeFileSync(f, JSON.stringify({ config: "Cfg1", gpus: { H100: { address: "Addr1", demo: false }, dH100: { address: "Addr2" } } }));
    const a = loadAddresses(f)!;
    expect(a.gpuIndex).toEqual({ H100: "Addr1", dH100: "Addr2" });
    expect(a.config).toBe("Cfg1");
    expect(loadAddresses(join(dir, "missing.json"))).toBeNull();
  });
  test("redacts api keys from urls", () => {
    expect(redactUrl("https://devnet.helius-rpc.com/?api-key=SECRET")).toBe("https://devnet.helius-rpc.com/?<redacted>");
  });
});
