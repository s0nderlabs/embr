import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentKeyPath, loadAgentSigner } from "../src/keys";
import { PairError, PairingStore, sha256 } from "../src/pairings";

const OWNER = "4YciL3NenfAh875KCmkmt18Dey5nUtdk4CbAxSHoMmKo";
const dirs: string[] = [];
function store(o: Partial<ConstructorParameters<typeof PairingStore>[0]> = {}) {
  const d = mkdtempSync(join(tmpdir(), "embr-agent-test-"));
  dirs.push(d);
  return new PairingStore({
    stateDir: join(d, "state"),
    keysDir: join(d, "keys"),
    mcpPublicUrl: "https://api.embr.s0nderlabs.com/mcp",
    maxPerOwner: 3,
    maxPerHour: 100,
    isFunded: async (_o, agents) => agents.map(() => false),
    ...o,
  });
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("pairings", () => {
  test("a pairing writes a 600 key file, stores only the token hash, and resolves its token", async () => {
    const s = store();
    const r = await s.pair(OWNER);
    expect(r.mcpUrl).toBe(`https://api.embr.s0nderlabs.com/mcp/${r.token}`);
    expect(r.token.length).toBeGreaterThanOrEqual(40);
    const keyFile = agentKeyPath((s as any).o.keysDir, OWNER, r.agentPubkey);
    expect(statSync(keyFile).mode & 0o777).toBe(0o600);
    const signer = await loadAgentSigner((s as any).o.keysDir, OWNER, r.agentPubkey);
    expect(String(signer.address)).toBe(r.agentPubkey);
    const file = readFileSync(join((s as any).o.stateDir, "pairings.json"), "utf8");
    expect(file).not.toContain(r.token);
    expect(file).toContain(sha256(r.token));
    expect(statSync(join((s as any).o.stateDir, "pairings.json")).mode & 0o777).toBe(0o600);
    expect(s.resolve(r.token)?.agent).toBe(r.agentPubkey);
    expect(s.resolve(r.token.slice(0, -1) + (r.token.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(s.resolve("")).toBeNull();
  });

  test("every pairing gets a fresh agent key (re-pairing never hands out a funded key)", async () => {
    const s = store();
    const a = await s.pair(OWNER);
    const b = await s.pair(OWNER);
    expect(a.agentPubkey).not.toBe(b.agentPubkey);
    expect(s.resolve(a.token)?.agent).toBe(a.agentPubkey);
    expect(s.resolve(b.token)?.agent).toBe(b.agentPubkey);
  });

  test("survives a restart", async () => {
    const s = store();
    const r = await s.pair(OWNER);
    const again = new PairingStore({ ...(s as any).o });
    expect(again.resolve(r.token)?.owner).toBe(OWNER);
  });

  test("bad owner is refused", async () => {
    await expect(store().pair("../../etc/passwd")).rejects.toBeInstanceOf(PairError);
  });

  test("per-owner cap prunes the oldest unfunded pairing past its grace window, never a funded one", async () => {
    let t = 1_000_000;
    const funded = new Set<string>();
    const lookups: string[][] = [];
    const s = store({
      now: () => t,
      graceSecs: 900,
      isFunded: async (_o, agents) => {
        lookups.push(agents);
        return agents.map((a) => funded.has(a));
      },
    });
    const p1 = await s.pair(OWNER);
    t += 1000;
    const p2 = await s.pair(OWNER);
    t += 1000;
    const p3 = await s.pair(OWNER);
    funded.add(p1.agentPubkey);
    t += 1000;
    expect(lookups).toEqual([]); // under the cap: no RPC at all
    const p4 = await s.pair(OWNER); // drops p2 (oldest unfunded, past grace); p1 is funded
    expect(lookups).toEqual([[p1.agentPubkey, p2.agentPubkey, p3.agentPubkey]]); // one batched lookup
    expect(s.resolve(p1.token)).not.toBeNull();
    expect(s.resolve(p2.token)).toBeNull();
    expect(existsSync(agentKeyPath((s as any).o.keysDir, OWNER, p2.agentPubkey))).toBe(false);
    expect(existsSync(agentKeyPath((s as any).o.keysDir, OWNER, p1.agentPubkey))).toBe(true);
    expect(s.resolve(p3.token)).not.toBeNull();
    expect(s.resolve(p4.token)).not.toBeNull();
    // now p3 and p4 are inside the grace window and p1 is funded: nothing can be pruned
    funded.add(p3.agentPubkey);
    await expect(s.pair(OWNER)).rejects.toMatchObject({ code: "RateLimited" });
  });

  test("pruning never touches another owner's pairings", async () => {
    let t = 1_000_000;
    const OTHER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    const s = store({ now: () => t, graceSecs: 900, maxPerOwner: 2 });
    const victim = await s.pair(OWNER);
    t += 1000;
    for (let i = 0; i < 4; i++) {
      await s.pair(OTHER);
      t += 1000;
    }
    expect(s.resolve(victim.token)?.owner).toBe(OWNER);
    expect(s.ofOwner(OTHER).length).toBe(2);
  });

  test("global hourly cap", async () => {
    const s = store({ maxPerHour: 2, maxPerOwner: 100 });
    await s.pair(OWNER);
    await s.pair(OWNER);
    await expect(s.pair(OWNER)).rejects.toMatchObject({ code: "RateLimited" });
  });
});
