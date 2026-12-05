// PDA helpers for every seeded account of the embr program (docs/DESIGN.md section 4), plus the
// associated token account and the Phoenix PDAs the actions need.
//
// Synchronous on purpose (UI friendly): derivation uses @embr/phoenix's zero-dependency
// findProgramAddress (SHA-256 + ed25519 curve check), cross-checked in test/tx.test.ts against the
// Codama-generated async finders in src/generated/pdas.
import {
  SYSTEM_PROGRAM_ID,
  base58Decode,
  findProgramAddress,
  getAssociatedTokenAddress,
  getVaultAddress as phoenixVaultAddress,
} from "@embr/phoenix";
import { address, type Address } from "@solana/kit";
import { PROGRAM_ID } from "./constants";
import type { Side } from "./math";

export type Seedable = Address | string;

const enc = new TextEncoder();
const key = (a: Seedable): Uint8Array => {
  const b = base58Decode(a);
  if (b.length !== 32) throw new Error(`not a 32-byte address: ${a}`);
  return b;
};
const u32le = (v: number | bigint): Uint8Array => {
  const n = BigInt(v);
  if (n < 0n || n > 0xffff_ffffn) throw new Error(`u32 out of range: ${v}`);
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, Number(n), true);
  return b;
};
export const u64le = (v: number | bigint | string): Uint8Array => {
  const n = BigInt(v);
  if (n < 0n || n > 0xffff_ffff_ffff_ffffn) throw new Error(`u64 out of range: ${v}`);
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
};

/** A derived address and its bump. */
export interface Pda {
  address: Address;
  bump: number;
}

function derive(seeds: Uint8Array[], programId: string = PROGRAM_ID): Pda {
  const [a, bump] = findProgramAddress(seeds, programId);
  return { address: address(a), bump };
}

/**
 * GpuIndex id bytes: the ASCII id ("H100", "dH100") zero-padded to 8 bytes, as register_gpu stores
 * it. Pass a Uint8Array of length 8 to use raw bytes.
 */
export function gpuIdBytes(id: string | Uint8Array): Uint8Array {
  if (id instanceof Uint8Array) {
    if (id.length !== 8) throw new Error("gpu id must be 8 bytes");
    return id;
  }
  const raw = enc.encode(id);
  if (raw.length === 0 || raw.length > 8) throw new Error(`gpu id must be 1..8 ASCII bytes: ${id}`);
  const out = new Uint8Array(8);
  out.set(raw);
  return out;
}

/** Inverse of gpuIdBytes: strips trailing zero bytes. */
export function gpuIdString(bytes: Uint8Array | ReadonlyArray<number>): string {
  const b = Uint8Array.from(bytes);
  let end = b.length;
  while (end > 0 && b[end - 1] === 0) end--;
  return new TextDecoder().decode(b.subarray(0, end));
}

export const configPda = (programId?: string): Pda => derive([enc.encode("config")], programId);
export const execPda = (programId?: string): Pda => derive([enc.encode("exec")], programId);
export const execUsdPda = (programId?: string): Pda => derive([enc.encode("exec_usd")], programId);
/** `["exec_tok", mint]`: the Exec PDA's scratch token account for a Long or Short mint. */
export const execTokPda = (mint: Seedable, programId?: string): Pda => derive([enc.encode("exec_tok"), key(mint)], programId);
/** `["gpu", gpu_id [u8;8]]`. */
export const gpuIndexPda = (gpuId: string | Uint8Array, programId?: string): Pda =>
  derive([enc.encode("gpu"), gpuIdBytes(gpuId)], programId);
/** `["series", gpu_index, month u32 le]`; month index m = year * 12 + (month - 1). */
export const seriesPda = (gpuIndex: Seedable, month: number, programId?: string): Pda =>
  derive([enc.encode("series"), key(gpuIndex), u32le(month)], programId);
/** `["vault", series]`: the series tUSD vault. */
export const vaultPda = (series: Seedable, programId?: string): Pda => derive([enc.encode("vault"), key(series)], programId);
/** `["pos", series, owner, nonce u64 le]`. */
export const positionPda = (series: Seedable, owner: Seedable, nonce: number | bigint | string, programId?: string): Pda =>
  derive([enc.encode("pos"), key(series), key(owner), u64le(nonce)], programId);
/** `["intent", owner, nonce u64 le]`. */
export const intentPda = (owner: Seedable, nonce: number | bigint | string, programId?: string): Pda =>
  derive([enc.encode("intent"), key(owner), u64le(nonce)], programId);
/** `["agent", owner, agent]`: the AgentAllowance. */
export const allowancePda = (owner: Seedable, agent: Seedable, programId?: string): Pda =>
  derive([enc.encode("agent"), key(owner), key(agent)], programId);
/** `["approval", allowance, nonce u64 le]`. */
export const approvalPda = (allowance: Seedable, nonce: number | bigint | string, programId?: string): Pda =>
  derive([enc.encode("approval"), key(allowance), u64le(nonce)], programId);
/** `["drip", recipient]`: the FaucetUser cooldown record. */
export const faucetUserPda = (recipient: Seedable, programId?: string): Pda => derive([enc.encode("drip"), key(recipient)], programId);

/** Associated token account (classic SPL Token program). Owner may be a PDA. */
export function ata(owner: Seedable, mint: Seedable): Address {
  return address(getAssociatedTokenAddress(owner, mint));
}

/** Phoenix vault of `mint` in `market` (`["vault", market, mint]` of the Phoenix program). */
export const phoenixVault = (market: Seedable, mint: Seedable): Address => address(phoenixVaultAddress(market, mint));

/** The Long or Short mint of a series for a side. */
export function mintForSide(series: { longMint: Seedable; shortMint: Seedable }, side: Side): Address {
  return address(side === "long" ? series.longMint : series.shortMint);
}

/** The Phoenix market of a series for a side (null when set_markets has not run yet). */
export function marketForSide(series: { longMarket: Seedable; shortMarket: Seedable }, side: Side): Address | null {
  const m = side === "long" ? series.longMarket : series.shortMarket;
  return m === DEFAULT_PUBKEY ? null : address(m);
}

/** The all-zero pubkey (an unset Pubkey field); same bytes as the system program id. */
export const DEFAULT_PUBKEY = SYSTEM_PROGRAM_ID;

/** A fresh random u64 nonce (as bigint) for Position / Intent / Approval seeds. */
export function randomNonce(): bigint {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  // Keep it below 2^53 so it also survives JSON number round trips in tooling.
  b[6] = b[6]! & 0x1f;
  b[7] = 0;
  const n = new DataView(b.buffer).getBigUint64(0, true);
  return n === 0n ? 1n : n;
}
