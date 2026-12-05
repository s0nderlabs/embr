// Devnet access for the standby poster: read a GpuIndex, send post_fix / carry_fix signed by the
// standby poster key. Uses @solana/kit and the Codama client generated from the embr IDL.

import { readFileSync } from "node:fs";
import { address, createKeyPairSignerFromBytes, type Address, type Instruction, type KeyPairSigner } from "@solana/kit";
import { createEmbrRpc, PUBLIC_DEVNET_RPC } from "@embr/client/src/config";
import { EmbrTxError, type EmbrRpc } from "@embr/client/src/decode";
import { buildAndSend, simulate, type SimulationResult } from "@embr/client/src/tx";
import {
  fetchMaybeGpuIndex,
  findGpuIndexPda,
  getCarryFixInstruction,
  getPostFixInstruction,
  type GpuIndex,
} from "@embr/client/src/generated";
import { gpuIdBytes } from "./config";

export type Rpc = EmbrRpc;

/** RPC with the client's 429 / outage fallback (EMBR_RPC_FALLBACK_URL, else public devnet). */
export function makeRpc(url: string, fallback: string | undefined = process.env.EMBR_RPC_FALLBACK_URL): Rpc {
  const fb = fallback || (url === PUBLIC_DEVNET_RPC ? undefined : PUBLIC_DEVNET_RPC);
  return createEmbrRpc({ rpcUrl: url, fallbackRpcUrl: fb });
}

export async function loadSigner(path: string): Promise<KeyPairSigner> {
  const bytes = new Uint8Array(JSON.parse(readFileSync(path, "utf8")) as number[]);
  return await createKeyPairSignerFromBytes(bytes);
}

/** GpuIndex address: from ops/addresses.devnet.json when listed, else the PDA ["gpu", ascii id]. */
export async function gpuIndexAddress(gpuId: string, listed?: string): Promise<Address> {
  if (listed) return address(listed);
  const [pda] = await findGpuIndexPda({ gpuId: gpuIdBytes(gpuId) });
  return pda;
}

export interface IndexState {
  address: Address;
  nextDay: number;
  hasFirst: boolean;
  firstDay: number;
  lastValue: number;
  posters: string[];
  daySecs: number;
  graceSecs: number;
  raw: GpuIndex;
}

export async function readIndex(rpc: Rpc, addr: Address): Promise<IndexState | null> {
  const acc = await fetchMaybeGpuIndex(rpc, addr, { commitment: "confirmed" });
  if (!acc.exists) return null;
  const d = acc.data;
  return {
    address: addr,
    nextDay: d.nextDay,
    hasFirst: d.hasFirst !== 0,
    firstDay: d.firstDay,
    lastValue: d.lastValue,
    posters: d.posters.map(String),
    daySecs: d.daySecs,
    graceSecs: d.graceSecs,
    raw: d,
  };
}

/** One line for logs and daily/<D>.json notes: the typed error code, program error and detail. */
export function txErrorText(e: unknown): string {
  if (e instanceof EmbrTxError) {
    const parts = [e.code, e.programCode !== undefined ? `custom ${e.programCode}` : "", e.detail ?? "", e.message, e.signature ? `sig ${e.signature}` : ""];
    return parts.filter((x) => x.length > 0).join(" | ");
  }
  return String((e as Error)?.message ?? e);
}

/**
 * Simulate, sign, send and wait for `confirmed` through @embr/client buildAndSend (rebroadcast,
 * blockhash-expiry rebuild with a last history check, typed program errors). Throws an Error whose
 * message is txErrorText of the failure.
 */
export async function sendIx(rpc: Rpc, signer: KeyPairSigner, ix: Instruction): Promise<string> {
  try {
    return (await buildAndSend({ rpc, signer }, [ix])).signature;
  } catch (e) {
    throw new Error(txErrorText(e), { cause: e });
  }
}

/** Simulate only (nothing is signed or sent). */
export async function simulateIx(rpc: Rpc, signer: KeyPairSigner, ix: Instruction): Promise<SimulationResult> {
  return simulate({ rpc, signer }, [ix]);
}

export function hexBytes(h: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/.test(h)) throw new Error("evidence hash must be 64 hex chars");
  return Uint8Array.from({ length: 32 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));
}

export type FixParams = { day_id: number; values: number[]; held_mask: number; evidence_hash: string };

export function postFixIx(signer: KeyPairSigner, gpuIndex: Address, p: FixParams): Instruction {
  return getPostFixInstruction({
    poster: signer,
    gpuIndex,
    day: p.day_id,
    values: p.values,
    heldMask: p.held_mask,
    evidenceHash: hexBytes(p.evidence_hash),
  });
}

export async function postFix(rpc: Rpc, signer: KeyPairSigner, gpuIndex: Address, p: FixParams): Promise<string> {
  return sendIx(rpc, signer, postFixIx(signer, gpuIndex, p));
}

export async function carryFix(rpc: Rpc, signer: KeyPairSigner, gpuIndex: Address, dayId: number): Promise<string> {
  return sendIx(rpc, signer, getCarryFixInstruction({ caller: signer, gpuIndex, day: dayId }));
}
