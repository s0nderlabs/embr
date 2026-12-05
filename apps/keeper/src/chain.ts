// RPC, signers and a robust send loop (send, then poll statuses; never websockets).
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type TransactionSigner,
} from "@solana/kit";
import { existsSync, readFileSync } from "node:fs";
import { rpcUrl, scrub } from "./env";

export type Rpc = ReturnType<typeof createSolanaRpc>;

let rpcSingleton: Rpc | null = null;
export function rpc(): Rpc {
  return (rpcSingleton ??= createSolanaRpc(rpcUrl()));
}
/** Tests only: swap in a fake RPC (null restores the real one on next use). */
export function setRpc(r: Rpc | null) {
  rpcSingleton = r;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const signerCache = new Map<string, KeyPairSigner>();

/** Loads a 64-byte JSON keypair file into a signer. Never prints the secret. One instance per file. */
export async function loadSigner(path: string): Promise<KeyPairSigner> {
  const hit = signerCache.get(path);
  if (hit) return hit;
  if (!existsSync(path)) throw new Error(`key file missing: ${path}`);
  const bytes = Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]);
  const s = await createKeyPairSignerFromBytes(bytes);
  bytes.fill(0);
  signerCache.set(path, s);
  return s;
}

// ------------------------------------------------------------------------------------- errors

const json = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array ? `<${x.length} bytes>` : x));

/** Everything useful in a (kit) error, flattened: message chain, logs, custom program code. */
export interface TxErrorInfo {
  message: string;
  custom: number | null;
  logs: string[];
}

export function errorInfo(e: unknown): TxErrorInfo {
  const parts: string[] = [];
  const logs: string[] = [];
  let custom: number | null = null;
  const seen = new Set<unknown>();
  const walk = (x: any, depth: number) => {
    if (!x || depth > 6 || seen.has(x)) return;
    seen.add(x);
    if (typeof x.message === "string") parts.push(x.message);
    const ctx = x.context;
    if (ctx && typeof ctx === "object") {
      if (Array.isArray(ctx.logs)) logs.push(...ctx.logs.map(String));
      if (typeof ctx.code === "number" && custom === null && ctx.code >= 0 && ctx.code < 1_000_000) {
        // kit puts the program's custom code in context.code of the InstructionError cause
        if (/custom/i.test(String(ctx.errorName ?? x.message ?? ""))) custom = ctx.code;
      }
    }
    if (x.cause) walk(x.cause, depth + 1);
  };
  walk(e, 0);
  const all = scrub(parts.join(" | ") + (logs.length ? "" : ` ${json((e as any)?.context ?? "")}`));
  if (custom === null) {
    const m = /custom program error: 0x([0-9a-f]+)/i.exec(all + logs.join("\n"));
    if (m) custom = parseInt(m[1]!, 16);
    const m2 = /"Custom":\s*(\d+)/.exec(all);
    if (custom === null && m2) custom = Number(m2[1]);
  }
  return { message: all.slice(0, 600), custom, logs };
}

export class TxError extends Error {
  constructor(
    readonly label: string,
    readonly info: TxErrorInfo,
    readonly signature?: string,
  ) {
    super(`${label} failed${info.custom !== null ? ` (custom ${info.custom})` : ""}: ${info.message}`);
  }
}

// ------------------------------------------------------------------------------------- send

/** Attaches signer objects to every signer meta whose address we hold (kit signs only those). */
function withSigners(ix: Instruction, signers: TransactionSigner[]): Instruction {
  if (!ix.accounts) return ix;
  const accounts = ix.accounts.map((m: any) => {
    const isSigner = m.role === AccountRole.READONLY_SIGNER || m.role === AccountRole.WRITABLE_SIGNER;
    if (!isSigner || m.signer) return m;
    const s = signers.find((x) => x.address === m.address);
    return s ? { ...m, signer: s } : m;
  });
  return { ...ix, accounts } as Instruction;
}

export interface SendOptions {
  /** Extra signers beyond the fee payer (instruction signer metas get them attached). */
  signers?: TransactionSigner[];
  /** Compute unit limit (adds a ComputeBudget instruction). */
  cuLimit?: number;
  log?: boolean;
}

const COMPUTE_BUDGET = address("ComputeBudget111111111111111111111111111111");
function setCuLimit(units: number): Instruction {
  const data = new Uint8Array(5);
  data[0] = 2;
  new DataView(data.buffer).setUint32(1, units, true);
  return { programAddress: COMPUTE_BUDGET, accounts: [], data } as Instruction;
}

const transient = (msg: string) =>
  /429|Too Many|fetch failed|timed out|ETIMEDOUT|ECONNRESET|socket|Blockhash not found|block height exceeded|503|502|network/i.test(msg);
/** The program (or the runtime) rejected the transaction: retrying cannot help. */
const programError = (info: TxErrorInfo) =>
  info.custom !== null || /simulation failed|Program failed|InstructionError|insufficient/i.test(info.message + info.logs.join(" "));
/** Send errors that prove the RPC dropped the transaction at preflight (never forwarded). */
const neverForwarded = (msg: string) => /Blockhash not found/i.test(msg);

/** Poll and backoff timings (tests shrink them). */
export const sendTiming = { pollMs: 1500, backoffMs: 1500, rebroadcastEvery: 3, unknownAfterMs: 180_000 };

/**
 * Sends one transaction and waits for `confirmed`. Throws TxError on a program error.
 *
 * Never double-executes: once a signed transaction may have reached a leader, the loop only
 * re-broadcasts those same bytes (same signature, idempotent) and polls its status until it lands
 * or its blockhash expires (block height past lastValidBlockHeight, re-checked with history).
 * Only then does it sign again with a fresh blockhash. If the outcome stays unknown (RPC down),
 * it throws instead of resending.
 */
export async function sendTx(
  label: string,
  feePayer: TransactionSigner,
  ixs: Instruction[],
  opts: SendOptions = {},
): Promise<string> {
  const signers = [feePayer, ...(opts.signers ?? [])];
  const all = [...(opts.cuLimit ? [setCuLimit(opts.cuLimit)] : []), ...ixs].map((ix) => withSigners(ix, signers));
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await sleep(sendTiming.backoffMs * attempt);
    let bh: { blockhash: any; lastValidBlockHeight: bigint };
    try {
      bh = (await retry(() => rpc().getLatestBlockhash({ commitment: "confirmed" }).send())).value;
    } catch (e) {
      throw new TxError(label, errorInfo(e));
    }
    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(feePayer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
      (m) => appendTransactionMessageInstructions(all, m),
    );
    const tx = await signTransactionMessageWithSigners(msg);
    const sig = getSignatureFromTransaction(tx);
    const wire = getBase64EncodedWireTransaction(tx);
    try {
      await rpc().sendTransaction(wire, { encoding: "base64", preflightCommitment: "confirmed" }).send();
    } catch (e) {
      const info = errorInfo(e);
      if (programError(info) || !transient(info.message)) throw new TxError(label, info, sig);
      lastErr = e;
      if (neverForwarded(info.message)) continue; // rejected at preflight: safe to sign again
      // otherwise the send may have reached a leader anyway: watch this signature below
    }
    if ((await awaitSignature(label, sig, wire, bh.lastValidBlockHeight)) === "confirmed") {
      if (opts.log !== false) console.log(`[tx] ${label}: ${sig}`);
      return sig;
    }
    lastErr = new Error(`${label}: ${sig} expired unconfirmed (blockhash past its last valid height)`);
  }
  throw new TxError(label, errorInfo(lastErr));
}

/** Polls one signature until confirmed, failed (TxError) or provably expired. */
async function awaitSignature(label: string, sig: string, wire: string, lastValid: bigint): Promise<"confirmed" | "expired"> {
  const failed = (err: unknown) => new TxError(label, { message: json(err), custom: customFromErr(err), logs: [] }, sig);
  const deadline = Date.now() + sendTiming.unknownAfterMs;
  for (let i = 1; ; i++) {
    await sleep(sendTiming.pollMs);
    try {
      const st = (await rpc().getSignatureStatuses([sig as any]).send()).value[0];
      if (st?.err) throw failed(st.err);
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return "confirmed";
      if (!st && i % sendTiming.rebroadcastEvery === 0) {
        const height = await rpc().getBlockHeight({ commitment: "confirmed" }).send();
        if (height > lastValid) {
          // the blockhash can no longer land a transaction: one last look, history included
          const fin = (await rpc().getSignatureStatuses([sig as any], { searchTransactionHistory: true }).send()).value[0];
          if (fin?.err) throw failed(fin.err);
          if (!fin) return "expired";
          if (fin.confirmationStatus === "confirmed" || fin.confirmationStatus === "finalized") return "confirmed";
        } else {
          // same bytes, same signature: a re-broadcast can never execute twice
          await rpc()
            .sendTransaction(wire as any, { encoding: "base64", skipPreflight: true, maxRetries: 0n })
            .send()
            .catch(() => undefined);
        }
      }
    } catch (e) {
      if (e instanceof TxError) throw e;
      const info = errorInfo(e);
      if (!transient(info.message)) throw new TxError(label, { ...info, message: `outcome unknown, not resent: ${info.message}` }, sig);
    }
    if (Date.now() > deadline) {
      throw new TxError(label, { message: `outcome unknown after ${sendTiming.unknownAfterMs / 1000} s, not resent (check ${sig})`, custom: null, logs: [] }, sig);
    }
  }
}

function customFromErr(err: unknown): number | null {
  const m = /"Custom":\s*"?(\d+)/.exec(json(err));
  return m ? Number(m[1]) : null;
}

// ------------------------------------------------------------------------------------- reads

export async function getAccount(addr: string): Promise<{ data: Uint8Array; lamports: bigint; owner: string } | null> {
  const r = await retry(() => rpc().getAccountInfo(address(addr), { encoding: "base64", commitment: "confirmed" }).send());
  if (!r.value) return null;
  return {
    data: Uint8Array.from(Buffer.from(r.value.data[0], "base64")),
    lamports: BigInt(r.value.lamports),
    owner: r.value.owner,
  };
}

export async function getAccounts(addrs: string[]): Promise<({ data: Uint8Array; lamports: bigint; owner: string } | null)[]> {
  const out: ({ data: Uint8Array; lamports: bigint; owner: string } | null)[] = [];
  for (let i = 0; i < addrs.length; i += 100) {
    const chunk = addrs.slice(i, i + 100).map((a) => address(a));
    const r = await retry(() => rpc().getMultipleAccounts(chunk, { encoding: "base64", commitment: "confirmed" }).send());
    for (const v of r.value) {
      out.push(v ? { data: Uint8Array.from(Buffer.from(v.data[0], "base64")), lamports: BigInt(v.lamports), owner: v.owner } : null);
    }
  }
  return out;
}

export async function balance(addr: string): Promise<bigint> {
  return BigInt((await retry(() => rpc().getBalance(address(addr), { commitment: "confirmed" }).send())).value);
}

const tokenAmount = (a: { data: Uint8Array } | null): bigint =>
  !a || a.data.length < 72 ? 0n : new DataView(a.data.buffer, a.data.byteOffset).getBigUint64(64, true);

export async function tokenBalance(addr: string): Promise<bigint> {
  return tokenAmount(await getAccount(addr));
}

/** Several SPL token balances in one getMultipleAccounts call (0 for a missing account). */
export async function tokenBalances(addrs: string[]): Promise<bigint[]> {
  return (await getAccounts(addrs)).map(tokenAmount);
}

export async function rentExempt(bytes: number): Promise<bigint> {
  return BigInt(await retry(() => rpc().getMinimumBalanceForRentExemption(BigInt(bytes)).send()));
}

export async function retry<T>(f: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      const info = errorInfo(e);
      if (i + 1 >= tries || !transient(info.message)) throw e;
      await sleep(1000 * (i + 1));
    }
  }
}

/** Chain time (the cluster's unix timestamp of the latest confirmed block), falls back to local. */
export async function chainNow(): Promise<number> {
  try {
    const slot = await retry(() => rpc().getSlot({ commitment: "confirmed" }).send());
    const t = await retry(() => rpc().getBlockTime(slot).send());
    if (t !== null) return Number(t);
  } catch {
    // fall back
  }
  return Math.floor(Date.now() / 1000);
}

export const addr = (s: string): Address => address(s);
