// v0 transaction builder: buildAndSend and its pieces.
//
// One flow for every action and every wallet (any @solana/kit TransactionSigner: Privy, Phantom,
// Solflare wallet-standard adapters, or a KeyPairSigner in scripts):
//   1. latest blockhash
//   2. v0 message: [SetComputeUnitLimit(1.4M), (SetComputeUnitPrice), ...instructions]
//   3. simulate (sigVerify off, unsigned) -> typed EmbrTxError on failure, units consumed on success
//   4. SetComputeUnitLimit = ceil(units * cuMargin)   (simulation + 10% by default)
//   5. sign: a single TransactionSendingSigner signs and sends itself (wallet-standard
//      signAndSendTransaction); otherwise sign locally and send base64 ourselves
//   6. poll getSignatureStatuses (rebroadcasting) until confirmed; if the blockhash expires
//      before it lands, rebuild with a fresh blockhash and sign again (maxSendAttempts)
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  isTransactionMessageWithSingleSendingSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  signTransactionMessageWithSigners,
  type AccountMeta,
  type AccountSignerMeta,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import { ASSOCIATED_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID, type PhoenixInstruction } from "@embr/phoenix";
import { DEFAULT_CONFIG, type ClientConfig } from "./config";
import { decodeTransactionError, EmbrTxError, type EmbrRpc } from "./decode";
import { ata } from "./pda";

export const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";
/** Well-known program ids, defined once in @embr/phoenix and re-exported here. */
export { ASSOCIATED_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID };
export const MAX_COMPUTE_UNITS = 1_400_000;
/** Base fee per signature (lamports). */
export const LAMPORTS_PER_SIGNATURE = 5_000n;

// ---------------------------------------------------------------------------------------------
// Small hand-encoded instructions (no extra dependencies)
// ---------------------------------------------------------------------------------------------

/** ComputeBudget SetComputeUnitLimit (tag 2, u32 LE). */
export function computeUnitLimitIx(units: number): Instruction {
  if (!Number.isInteger(units) || units <= 0 || units > MAX_COMPUTE_UNITS) throw new Error(`bad compute unit limit ${units}`);
  const data = new Uint8Array(5);
  data[0] = 2;
  new DataView(data.buffer).setUint32(1, units, true);
  return { programAddress: address(COMPUTE_BUDGET_PROGRAM_ID), accounts: [], data };
}

/** ComputeBudget SetComputeUnitPrice (tag 3, u64 LE micro-lamports per CU). */
export function computeUnitPriceIx(microLamports: bigint): Instruction {
  const data = new Uint8Array(9);
  data[0] = 3;
  new DataView(data.buffer).setBigUint64(1, microLamports, true);
  return { programAddress: address(COMPUTE_BUDGET_PROGRAM_ID), accounts: [], data };
}

/** Associated Token Account CreateIdempotent (tag 1): a no-op when the ATA already exists. */
export function createAtaIdempotentIx(a: { payer: TransactionSigner; owner: Address | string; mint: Address | string }): Instruction & { ata: Address } {
  const account = ata(a.owner, a.mint);
  const ix: Instruction = {
    programAddress: address(ASSOCIATED_TOKEN_PROGRAM_ID),
    accounts: [
      { address: a.payer.address, role: AccountRole.WRITABLE_SIGNER, signer: a.payer } as AccountSignerMeta,
      { address: account, role: AccountRole.WRITABLE },
      { address: address(a.owner), role: AccountRole.READONLY },
      { address: address(a.mint), role: AccountRole.READONLY },
      { address: address(SYSTEM_PROGRAM_ID), role: AccountRole.READONLY },
      { address: address(TOKEN_PROGRAM_ID), role: AccountRole.READONLY },
    ],
    data: new Uint8Array([1]),
  };
  return Object.assign(ix, { ata: account });
}

/**
 * Convert an @embr/phoenix instruction (plain string addresses) to a kit Instruction, attaching
 * `signer` to any signer account with its address (the trader).
 */
export function fromPhoenix(ix: PhoenixInstruction, signer: TransactionSigner): Instruction {
  return {
    programAddress: address(ix.programAddress),
    accounts: ix.accounts.map((m) => {
      const role = m.role as AccountRole;
      const isSigner = role === AccountRole.READONLY_SIGNER || role === AccountRole.WRITABLE_SIGNER;
      if (isSigner) {
        if (m.address !== signer.address) throw new Error(`phoenix instruction needs signer ${m.address}, got ${signer.address}`);
        return { address: signer.address, role, signer } as AccountSignerMeta;
      }
      return { address: address(m.address), role } as AccountMeta;
    }),
    data: ix.data,
  };
}

// ---------------------------------------------------------------------------------------------
// Message building and simulation
// ---------------------------------------------------------------------------------------------

export interface TxContext {
  rpc: EmbrRpc;
  /** Fee payer and the user's wallet signer. */
  signer: TransactionSigner;
  config?: Partial<ClientConfig>;
}

export interface Blockhash {
  blockhash: string;
  lastValidBlockHeight: bigint;
}

function cfgOf(ctx: TxContext) {
  return { ...DEFAULT_CONFIG, ...(ctx.config ?? {}) };
}

/** Build the v0 message (budget instructions first). */
export function buildMessage(
  signer: TransactionSigner,
  instructions: readonly Instruction[],
  blockhash: Blockhash,
  opts: { computeUnitLimit?: number; computeUnitPriceMicroLamports?: bigint } = {},
) {
  const budget: Instruction[] = [computeUnitLimitIx(opts.computeUnitLimit ?? MAX_COMPUTE_UNITS)];
  if (opts.computeUnitPriceMicroLamports && opts.computeUnitPriceMicroLamports > 0n) budget.push(computeUnitPriceIx(opts.computeUnitPriceMicroLamports));
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash.blockhash as never, lastValidBlockHeight: blockhash.lastValidBlockHeight }, m),
    (m) => appendTransactionMessageInstructions([...budget, ...instructions], m),
  );
}

/** Serialized size in bytes of the (unsigned) transaction, to check the 1232-byte limit. */
export function messageSize(message: ReturnType<typeof buildMessage>): number {
  const wire = getBase64EncodedWireTransaction(compileTransaction(message));
  return Math.floor((wire.length * 3) / 4) - (wire.endsWith("==") ? 2 : wire.endsWith("=") ? 1 : 0);
}

export interface SimulationResult {
  ok: boolean;
  unitsConsumed: number;
  logs: string[];
  error?: EmbrTxError;
  /** The compute unit limit buildAndSend would set (ceil(units * cuMargin)). */
  computeUnitLimit: number;
}

function programIdsOf(budgetCount: number, instructions: readonly Instruction[]): string[] {
  return [...Array<string>(budgetCount).fill(COMPUTE_BUDGET_PROGRAM_ID), ...instructions.map((i) => i.programAddress)];
}

function rpcError(e: unknown, what: string): EmbrTxError {
  if (e instanceof EmbrTxError) return e;
  return new EmbrTxError("RpcUnavailable", `${what}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
}

/** Simulate the instructions as one v0 transaction paid by ctx.signer (nothing is signed or sent). */
export async function simulate(ctx: TxContext, instructions: readonly Instruction[], blockhash?: Blockhash): Promise<SimulationResult> {
  const c = cfgOf(ctx);
  let bh = blockhash;
  if (!bh) {
    try {
      bh = (await ctx.rpc.getLatestBlockhash({ commitment: c.commitment }).send()).value as Blockhash;
    } catch (e) {
      throw rpcError(e, "getLatestBlockhash");
    }
  }
  const msg = buildMessage(ctx.signer, instructions, bh, { computeUnitPriceMicroLamports: c.computeUnitPriceMicroLamports });
  const wire = getBase64EncodedWireTransaction(compileTransaction(msg));
  let r;
  try {
    r = await ctx.rpc
      .simulateTransaction(wire, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: c.commitment })
      .send();
  } catch (e) {
    throw rpcError(e, "simulateTransaction");
  }
  const v = r.value;
  const logs = [...(v.logs ?? [])];
  const units = Number(v.unitsConsumed ?? 0n);
  const budgetCount = c.computeUnitPriceMicroLamports > 0n ? 2 : 1;
  // Integer math (units * 1.1 in floats gives 110000.00000000001 for 100_000).
  const marginBps = BigInt(Math.round(c.cuMargin * 10_000));
  const scaled = Number((BigInt(units) * marginBps + 9_999n) / 10_000n);
  const limit = Math.min(MAX_COMPUTE_UNITS, Math.max(1_000, scaled));
  if (v.err) {
    return { ok: false, unitsConsumed: units, logs, computeUnitLimit: limit, error: decodeTransactionError(v.err, { programIds: programIdsOf(budgetCount, instructions), logs }) };
  }
  return { ok: true, unitsConsumed: units, logs, computeUnitLimit: limit };
}

// ---------------------------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------------------------

export interface SendResult {
  signature: string;
  slot?: bigint;
  unitsConsumed: number;
  computeUnitLimit: number;
  /** 1 = first try; more when the blockhash expired and the message was rebuilt. */
  attempts: number;
}

export interface SendOptions {
  /** Skip the simulation (and use this limit instead). Not recommended: errors then come from the chain. */
  skipSimulation?: { computeUnitLimit: number };
  /** Called at each step (UI spinners). */
  onStatus?: (s: "simulating" | "signing" | "sent" | "confirmed" | "retrying", info?: { signature?: string; attempt: number }) => void;
  /** Poll interval for confirmation (ms). Default 1000. */
  pollMs?: number;
  /** Abort confirmation waiting after this long (ms) even if the blockhash is still valid. Default 90_000. */
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Readable text for anything a wallet throws: Error, a plain object (Solflare throws
 *  `{ code, message }` or `{ error: { message } }` shapes), or a string. Never "[object Object]". */
export function describeWalletError(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  const any = e as { message?: unknown; error?: { message?: unknown } | unknown; reason?: unknown; code?: unknown } | null;
  const nested = any && typeof any.error === "object" && any.error ? (any.error as { message?: unknown }).message : any?.error;
  const text = [any?.message, nested, any?.reason].find((x) => typeof x === "string" && x.length > 0) as string | undefined;
  if (text) return any?.code !== undefined ? `${text} (code ${String(any.code)})` : text;
  try {
    return JSON.stringify(e)?.slice(0, 200) ?? String(e);
  } catch {
    return String(e);
  }
}

function looksRejected(e: unknown): boolean {
  const any = e as { code?: unknown; name?: unknown; error?: { code?: unknown } } | null;
  if (any?.code === 4001 || any?.error?.code === 4001) return true;
  const msg = `${String(any?.name ?? "")} ${describeWalletError(e)}`;
  return /reject|denied|cancel|declin|dismiss|closed|user exited|exited_auth_flow/i.test(msg);
}

/**
 * Simulate, sign and send `instructions` as one v0 transaction paid by ctx.signer, then wait for
 * `confirmed`. Returns the signature or throws an EmbrTxError with a typed ErrorCode.
 */
export async function buildAndSend(ctx: TxContext, instructions: readonly Instruction[], opts: SendOptions = {}): Promise<SendResult> {
  const c = cfgOf(ctx);
  const pollMs = opts.pollMs ?? 1_000;
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const budgetCount = c.computeUnitPriceMicroLamports > 0n ? 2 : 1;
  const programIds = programIdsOf(budgetCount, instructions);
  let lastErr: EmbrTxError | null = null;

  for (let attempt = 1; attempt <= Math.max(1, c.maxSendAttempts); attempt++) {
    let bh: Blockhash;
    try {
      bh = (await ctx.rpc.getLatestBlockhash({ commitment: c.commitment }).send()).value as Blockhash;
    } catch (e) {
      throw rpcError(e, "getLatestBlockhash");
    }

    let limit: number;
    let units = 0;
    if (opts.skipSimulation) {
      limit = opts.skipSimulation.computeUnitLimit;
    } else {
      opts.onStatus?.("simulating", { attempt });
      const sim = await simulate(ctx, instructions, bh);
      if (!sim.ok) throw sim.error!;
      limit = sim.computeUnitLimit;
      units = sim.unitsConsumed;
    }

    const msg = buildMessage(ctx.signer, instructions, bh, {
      computeUnitLimit: limit,
      computeUnitPriceMicroLamports: c.computeUnitPriceMicroLamports,
    });

    opts.onStatus?.("signing", { attempt });
    let signature: string;
    let wire: string | null = null;
    try {
      if (isTransactionMessageWithSingleSendingSigner(msg)) {
        const sigBytes = await signAndSendTransactionMessageWithSigners(msg);
        signature = getBase58Decoder().decode(sigBytes);
      } else {
        const signed = await signTransactionMessageWithSigners(msg);
        signature = getSignatureFromTransaction(signed);
        wire = getBase64EncodedWireTransaction(signed);
      }
    } catch (e) {
      if (e instanceof EmbrTxError) throw e;
      if (looksRejected(e)) throw new EmbrTxError("WalletRejected", "the wallet declined to sign", { cause: e });
      throw new EmbrTxError("SimulationFailed", `signing failed: ${describeWalletError(e)}`, { cause: e });
    }

    const sendRaw = async () => {
      if (!wire) return;
      await ctx.rpc.sendTransaction(wire as never, { encoding: "base64", skipPreflight: true, maxRetries: 0n }).send();
    };
    if (wire) {
      try {
        await sendRaw();
      } catch (e) {
        throw rpcError(e, "sendTransaction");
      }
    }
    opts.onStatus?.("sent", { signature, attempt });

    // Confirmation loop: poll statuses, rebroadcast every ~3 polls, stop at blockhash expiry.
    const started = Date.now();
    let polls = 0;
    for (;;) {
      await sleep(pollMs);
      polls++;
      let st;
      try {
        st = (await ctx.rpc.getSignatureStatuses([signature as never], { searchTransactionHistory: false }).send()).value[0];
      } catch {
        st = undefined; // transient; the fallback transport already retried
      }
      if (st) {
        if (st.err) {
          let logs: string[] | undefined;
          try {
            const tx = await ctx.rpc
              .getTransaction(signature as never, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" })
              .send();
            logs = tx?.meta?.logMessages ? [...tx.meta.logMessages] : undefined;
          } catch {
            /* logs are a nicety */
          }
          throw decodeTransactionError(st.err, { programIds, logs, signature });
        }
        if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") {
          opts.onStatus?.("confirmed", { signature, attempt });
          return { signature, slot: st.slot, unitsConsumed: units, computeUnitLimit: limit, attempts: attempt };
        }
      }
      let height: bigint | null = null;
      try {
        height = await ctx.rpc.getBlockHeight({ commitment: c.commitment }).send();
      } catch {
        height = null;
      }
      if (height !== null && height > bh.lastValidBlockHeight) {
        // Last look (with history) before rebuilding: it may have landed in the final valid block,
        // and re-sending a fresh transaction then would execute the action twice.
        let late;
        try {
          late = (await ctx.rpc.getSignatureStatuses([signature as never], { searchTransactionHistory: true }).send()).value[0];
        } catch {
          throw new EmbrTxError("RpcUnavailable", "could not confirm whether the transaction landed; not retrying", { signature });
        }
        if (late && !late.err) {
          opts.onStatus?.("confirmed", { signature, attempt });
          return { signature, slot: late.slot, unitsConsumed: units, computeUnitLimit: limit, attempts: attempt };
        }
        if (late?.err) throw decodeTransactionError(late.err, { programIds, signature });
        lastErr = new EmbrTxError("BlockhashExpired", "the transaction did not land before its blockhash expired", { signature });
        break;
      }
      if (Date.now() - started > timeoutMs) {
        throw new EmbrTxError("RpcUnavailable", "timed out waiting for confirmation", { signature });
      }
      if (polls % 3 === 0) {
        try {
          await sendRaw();
        } catch {
          /* keep polling */
        }
      }
    }
    opts.onStatus?.("retrying", { attempt });
  }
  throw lastErr ?? new EmbrTxError("BlockhashExpired", "the transaction did not land");
}

/** Network fee estimate for a transaction with `signatures` signers and an optional priority fee. */
export function networkFeeLamports(signatures = 1, computeUnitLimit = 0, microLamportsPerCu = 0n): bigint {
  const priority = (BigInt(computeUnitLimit) * microLamportsPerCu + 999_999n) / 1_000_000n;
  return LAMPORTS_PER_SIGNATURE * BigInt(signatures) + priority;
}
