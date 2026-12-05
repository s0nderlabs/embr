import { describe, expect, test } from "bun:test";
import { generateKeyPair, getAddressFromPublicKey, getBase58Decoder, signBytes } from "@solana/kit";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isBase58Address, loadKeyFile, writeNewKeyFile } from "../src/keys";
import { agentPairMessage, checkPairProof, parsePairProof, SeenSignatures } from "../src/proof";

const T = 1_800_000_000;

describe("pairing proof", () => {
  test("the exact message", () => {
    expect(agentPairMessage("Own3r", 1700000000)).toBe("embr agent pairing\nowner: Own3r\nts: 1700000000");
  });

  test("a wallet signature over the message verifies; anything else does not", async () => {
    const kp = await generateKeyPair();
    const owner = await getAddressFromPublicKey(kp.publicKey);
    const sign = async (m: string) => getBase58Decoder().decode(await signBytes(kp.privateKey, new TextEncoder().encode(m)));
    const signature = await sign(agentPairMessage(owner, T));
    expect(await checkPairProof({ owner, ts: T, signature }, T + 300)).toBeNull();
    expect(await checkPairProof({ owner, ts: T, signature }, T + 301)).toContain("300 s");
    expect(await checkPairProof({ owner, ts: T, signature }, T - 301)).toContain("300 s");
    expect(await checkPairProof({ owner, ts: T + 1, signature }, T)).toContain("does not match");
    const other = await getAddressFromPublicKey((await generateKeyPair()).publicKey);
    expect(await checkPairProof({ owner: other, ts: T, signature }, T)).toContain("does not match");
    expect(await checkPairProof({ owner, ts: T, signature: "0OIl".repeat(22) }, T)).toContain("base58");
    expect(await checkPairProof({ owner, ts: T, signature: signature.slice(0, -4) }, T)).not.toBeNull();
  });

  test("body shape", () => {
    const owner = "4YciL3NenfAh875KCmkmt18Dey5nUtdk4CbAxSHoMmKo";
    const sig = "5".repeat(88);
    expect(parsePairProof({ owner, ts: T, signature: sig })).toEqual({ owner, ts: T, signature: sig });
    expect(parsePairProof({ owner, ts: "1", signature: sig })).toBeNull();
    expect(parsePairProof({ owner, ts: 1.5, signature: sig })).toBeNull();
    expect(parsePairProof({ owner: "x", ts: T, signature: sig })).toBeNull();
    expect(parsePairProof({ owner, ts: T })).toBeNull();
    expect(parsePairProof(null)).toBeNull();
  });

  test("a signature is claimed once and forgotten after its window", () => {
    const s = new SeenSignatures();
    expect(s.claim("a", T, T)).toBe(true);
    expect(s.claim("a", T, T + 10)).toBe(false);
    expect(s.claim("a", T, T + 301)).toBe(true); // too old to pass checkPairProof by then anyway
  });
});

describe("keys", () => {
  test("isBase58Address is a real 32-byte check", () => {
    expect(isBase58Address("4YciL3NenfAh875KCmkmt18Dey5nUtdk4CbAxSHoMmKo")).toBe(true);
    expect(isBase58Address("z".repeat(44))).toBe(false); // decodes to more than 32 bytes
    expect(isBase58Address("../../etc/passwd")).toBe(false);
    expect(isBase58Address(42)).toBe(false);
  });

  test("writeNewKeyFile writes a 600 solana-keygen file and refuses to overwrite", async () => {
    const d = mkdtempSync(join(tmpdir(), "embr-agent-key-"));
    try {
      const path = join(d, "sub", "k.json");
      const { address } = await writeNewKeyFile(() => path);
      expect(existsSync(path)).toBe(true);
      expect(statSync(path).mode & 0o777).toBe(0o600);
      expect(String((await loadKeyFile(path)).address)).toBe(address);
      await expect(writeNewKeyFile(() => path)).rejects.toThrow();
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
