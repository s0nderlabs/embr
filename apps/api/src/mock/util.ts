// Mock-only helpers: deterministic ids, a seeded RNG and bigint helpers. The series math comes
// from packages/client/src/math.ts so the fixtures follow the same code as the UI previews.
import { createHash } from "node:crypto";
import { TICK, TRADE_LOT, centRound, median, statusFromN as statusFromNCode } from "@embr/client/src/math";

// ---------------------------------------------------------------------------
// base58 + deterministic ids

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

/** A stable, valid-looking 32-byte base58 address for a label. Not a real PDA. */
export function addr(label: string): string {
  return base58(createHash("sha256").update(`embr-fixture:${label}`).digest());
}

/** A stable, valid-looking 64-byte base58 signature for a label. Not a real signature. */
export function sig(label: string): string {
  return base58(createHash("sha512").update(`embr-fixture-sig:${label}`).digest());
}

export function hex32(label: string): string {
  return createHash("sha256").update(`embr-fixture-hash:${label}`).digest("hex");
}

// ---------------------------------------------------------------------------
// Seeded RNG (mulberry32)

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(r: () => number, lo: number, hi: number): number {
  return lo + Math.floor(r() * (hi - lo + 1));
}

// ---------------------------------------------------------------------------
// bigint helpers

export const s = (v: bigint | number): string => v.toString();
export const big = (v: string | number | bigint): bigint => BigInt(v);
export const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;
export const minB = (a: bigint, b: bigint) => (a < b ? a : b);
export const maxB = (a: bigint, b: bigint) => (a > b ? a : b);
export const usdToMicro = (dollars: number): bigint => BigInt(Math.round(dollars * 100)) * TICK;
export const tokensToUnits = (t: number): bigint => BigInt(Math.round(t * 100)) * TRADE_LOT;

// ---------------------------------------------------------------------------
// DESIGN.md section 3: the one implementation lives in packages/client/src/math.ts. The mock
// only adds the shapes it needs (lowercase wire status, an any-k settle value for holdings).

/** Median of cloud values + cent round half up (DESIGN.md section 3). */
export const medianFix = (values: bigint[]): bigint => centRound(median(values));

/** Wire fix status (types.ts FixStatus is lowercase; math.ts returns the on-chain upper case). */
export const statusFromN = (n: number): "full" | "degraded" | "demo" =>
  statusFromNCode(n).toLowerCase() as "full" | "degraded" | "demo";
