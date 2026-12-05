import { describe, expect, test } from "bun:test";
import { base58Decode, sha256 } from "@embr/phoenix";
import { createAccountWithSeed, createMetadataV3, decodeMint, initializeMint2, seededAddress, setAuthority, TOKEN_PROGRAM } from "../src/spl";
import { errorInfo } from "../src/chain";
import { base58Encode } from "@embr/phoenix";

const A = "Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6";
const B = "FgtE6fU4rpwDPEKBr77dsukkBnvSs5x9fajiTCKGnuxP";

describe("spl encoders", () => {
  test("createAccountWithSeed: bincode tag 3, base, u64-length seed, lamports, space, owner", () => {
    const ix = createAccountWithSeed({ payer: A, newAccount: B, base: A, seed: "embr-x", lamports: 5n, space: 82, owner: TOKEN_PROGRAM });
    const d = ix.data!;
    expect(Array.from(d.subarray(0, 4))).toEqual([3, 0, 0, 0]);
    expect(Buffer.from(d.subarray(4, 36))).toEqual(Buffer.from(base58Decode(A)));
    expect(Array.from(d.subarray(36, 44))).toEqual([6, 0, 0, 0, 0, 0, 0, 0]);
    expect(new TextDecoder().decode(d.subarray(44, 50))).toBe("embr-x");
    expect(d.length).toBe(4 + 32 + 8 + 6 + 8 + 8 + 32);
    expect(ix.accounts!.length).toBe(2); // base == payer: no third account
  });
  test("seeded address = sha256(base | seed | owner)", async () => {
    const want = base58Encode(sha256(new Uint8Array([...base58Decode(A), ...new TextEncoder().encode("embr-x"), ...base58Decode(TOKEN_PROGRAM)])));
    expect(await seededAddress(A, "embr-x", TOKEN_PROGRAM)).toBe(want);
  });
  test("initializeMint2 without freeze authority is 35 bytes", () => {
    const d = initializeMint2({ mint: B, decimals: 6, mintAuthority: A }).data!;
    expect(d[0]).toBe(20);
    expect(d[1]).toBe(6);
    expect(d.length).toBe(35);
    expect(d[34]).toBe(0);
  });
  test("setAuthority MintTokens", () => {
    const d = setAuthority({ account: B, current: A, type: 0, newAuthority: B }).data!;
    expect(Array.from(d.subarray(0, 3))).toEqual([6, 0, 1]);
    expect(d.length).toBe(35);
  });
  test("CreateMetadataAccountV3 data: tag 33, borsh strings, no creators/collection/uses, mutable, no details", () => {
    const ix = createMetadataV3({ metadata: B, mint: B, mintAuthority: A, payer: A, updateAuthority: A, name: "embr test dollar", symbol: "tUSD", uri: "" });
    const d = ix.data!;
    expect(d[0]).toBe(33);
    expect(new DataView(d.buffer, d.byteOffset).getUint32(1, true)).toBe(16);
    expect(new TextDecoder().decode(d.subarray(5, 21))).toBe("embr test dollar");
    expect(Array.from(d.subarray(d.length - 6))).toEqual([0, 0, 0, 0, 1, 0]);
    expect(ix.accounts!.length).toBe(7);
  });
  test("decodeMint", () => {
    const d = new Uint8Array(82);
    d[0] = 1;
    d.set(base58Decode(A), 4);
    new DataView(d.buffer).setBigUint64(36, 42n, true);
    d[44] = 6;
    d[45] = 1;
    expect(decodeMint(d)).toEqual({ mintAuthority: A, supply: 42n, decimals: 6, freezeAuthority: null });
  });
});

describe("errorInfo", () => {
  test("finds the custom program code in a kit-style cause chain and scrubs keys", () => {
    const e = {
      message: "Transaction simulation failed https://x/?api-key=SECRET123",
      context: { logs: ["Program log: AnchorError ... Error Number: 6047"] },
      cause: { message: "custom program error #6047", context: { code: 6047, index: 2 } },
    };
    const i = errorInfo(e);
    expect(i.custom).toBe(6047);
    expect(i.message.includes("SECRET123")).toBe(false);
    expect(i.logs.length).toBe(1);
  });
  test("parses 'custom program error: 0x...'", () => {
    expect(errorInfo({ message: "failed: custom program error: 0x179f" }).custom).toBe(6047);
  });
});
