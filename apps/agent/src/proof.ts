// Pairing ownership proof: the owner's wallet signs (signMessage, plain UTF-8 bytes, no prefix)
//
//   embr agent pairing
//   owner: <owner address>
//   ts: <unix seconds>
//
// and POST /v1/agent/pair sends {owner, ts, signature} (signature in base58). Phantom, Solflare and
// Privy all sign raw message bytes this way. A proof is good for PAIR_PROOF_WINDOW_SECS either side
// of the server clock, and each signature is accepted once.
import { getBase58Encoder, getPublicKeyFromAddress, signatureBytes, verifySignature } from "@solana/kit";
import { isBase58Address } from "./keys";

export const PAIR_PROOF_WINDOW_SECS = 300;

/** The exact message the owner signs to pair an agent (UTF-8, "\n" line breaks). */
export function agentPairMessage(owner: string, ts: number): string {
  return `embr agent pairing\nowner: ${owner}\nts: ${ts}`;
}

export interface PairProof {
  owner: string;
  ts: number;
  signature: string;
}

/** Shape check of a pair body. Null when it is not {owner: address, ts: integer, signature: string}. */
export function parsePairProof(b: unknown): PairProof | null {
  if (!b || typeof b !== "object") return null;
  const o = b as Record<string, unknown>;
  if (!isBase58Address(o.owner)) return null;
  if (typeof o.ts !== "number" || !Number.isSafeInteger(o.ts)) return null;
  if (typeof o.signature !== "string" || o.signature.length < 64 || o.signature.length > 100) return null;
  return { owner: o.owner, ts: o.ts, signature: o.signature };
}

/** Why a proof is refused, or null when the owner really signed it within the window. */
export async function checkPairProof(p: PairProof, now: number): Promise<string | null> {
  if (Math.abs(now - p.ts) > PAIR_PROOF_WINDOW_SECS) return `ts is more than ${PAIR_PROOF_WINDOW_SECS} s away from the server clock; sign a fresh pairing message`;
  let sig: Uint8Array;
  try {
    sig = new Uint8Array(getBase58Encoder().encode(p.signature));
  } catch {
    return "signature must be base58";
  }
  if (sig.length !== 64) return "signature must be 64 bytes (base58)";
  try {
    const key = await getPublicKeyFromAddress(p.owner as never);
    const ok = await verifySignature(key, signatureBytes(sig), new TextEncoder().encode(agentPairMessage(p.owner, p.ts)));
    return ok ? null : "signature does not match the owner and the pairing message";
  } catch {
    return "signature does not match the owner and the pairing message";
  }
}

/** Remembers accepted signatures until they could no longer pass the time window (no replay). */
export class SeenSignatures {
  private seen = new Map<string, number>();
  /** True when the signature is new (and records it); false when it was used already. */
  claim(signature: string, ts: number, now: number): boolean {
    for (const [s, until] of this.seen) if (until < now) this.seen.delete(s);
    if (this.seen.has(signature)) return false;
    this.seen.set(signature, ts + PAIR_PROOF_WINDOW_SECS);
    return true;
  }
}
