// POST /v1/faucet: rate limits (per IP and per wallet), optional Cloudflare Turnstile, then the
// program's `faucet` instruction signed by our faucet operator (fee + rent payer). The program
// mints drip_amount tUSD into the recipient's ATA (created idempotently) and moves
// drip_lamports SOL from the operator; cooldown and the global cap are enforced on-chain too.
import { readFileSync } from "node:fs";
import {
  type Address,
  type KeyPairSigner,
  address,
  appendTransactionMessageInstruction,
  createKeyPairSignerFromBytes,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from "@solana/kit";
import { findFaucetUserPda, getFaucetInstructionAsync } from "@embr/client/src/generated";
import type { FaucetResponse } from "@embr/client/src/types";
import { base58Decode } from "@embr/phoenix";
import { decodeFaucetUser } from "./chain";
import { customErrorCode, programErrorName } from "./events";
import type { Rpc } from "./rpc";
import { RpcError } from "./rpc";
import type { LiveState } from "./state";

export interface FaucetOptions {
  keyPath: string | null;
  perIpPerHour: number;
  /** All drips per hour, every IP together: bounds how fast the operator's SOL can drain. */
  globalPerHour?: number;
  turnstileSecret: string | null;
  fetch?: typeof fetch;
}

export type FaucetResult = { status: 200 | 400 | 403 | 429 | 500 | 503; body: FaucetResponse | { error: string; message?: string; retryAt?: number } };

export function isAddress(s: unknown): s is string {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  try {
    return base58Decode(s).length === 32;
  } catch {
    return false;
  }
}

/** The transaction was sent but not seen confirmed: it may still land, so its rate slots stay used. */
class MaybeLanded extends Error {}

function dropOne(list: number[], t: number): void {
  const i = list.lastIndexOf(t);
  if (i >= 0) list.splice(i, 1);
}

export class Faucet {
  private signer: KeyPairSigner | null = null;
  private ipHits = new Map<string, number[]>();
  private walletLocks = new Set<string>();
  private walletNext = new Map<string, number>();
  private recent: number[] = [];
  readonly opts: FaucetOptions;
  loadError: string | null = null;
  drips = 0;

  constructor(
    private readonly st: LiveState,
    private readonly rpc: Rpc,
    opts: FaucetOptions,
  ) {
    this.opts = opts;
  }

  async init(): Promise<void> {
    if (!this.opts.keyPath) {
      this.loadError = "EMBR_FAUCET_KEY_PATH not set";
      return;
    }
    try {
      const bytes = new Uint8Array(JSON.parse(readFileSync(this.opts.keyPath, "utf8")) as number[]);
      this.signer = await createKeyPairSignerFromBytes(bytes);
      this.loadError = null;
    } catch (e) {
      this.loadError = `cannot load faucet key: ${(e as Error).message}`;
    }
  }

  get operator(): string | null {
    return this.signer?.address ?? null;
  }

  /** Sliding one-hour window per IP. */
  private ipAllowed(ip: string, now: number): { ok: boolean; retryAt?: number } {
    const hits = (this.ipHits.get(ip) ?? []).filter((t) => t > now - 3600);
    if (hits.length >= this.opts.perIpPerHour) return { ok: false, retryAt: hits[0]! + 3600 };
    hits.push(now);
    this.ipHits.set(ip, hits);
    return { ok: true };
  }

  private async turnstile(token: string | undefined, ip: string): Promise<boolean> {
    if (!this.opts.turnstileSecret) return true;
    if (!token || token.length > 2048) return false;
    try {
      const res = await (this.opts.fetch ?? fetch)("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: this.opts.turnstileSecret, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(8_000),
      });
      const j = (await res.json()) as { success?: boolean };
      return j.success === true;
    } catch {
      return false;
    }
  }

  async drip(req: { wallet?: unknown; turnstileToken?: unknown }, ip: string): Promise<FaucetResult> {
    const now = this.st.now();
    if (!isAddress(req.wallet)) return { status: 400, body: { error: "BadRequest", message: "wallet must be a base58 Solana address" } };
    const wallet = req.wallet;
    const cfg = this.st.snap.config;
    if (!this.signer || !cfg) return { status: 503, body: { error: "Internal", message: this.signer ? "program not initialized yet" : "faucet is not configured on this server" } };
    if (!cfg.faucetOperators.includes(this.signer.address)) return { status: 503, body: { error: "Internal", message: "this server's faucet key is not a faucet operator on-chain" } };
    if (!(await this.turnstile(typeof req.turnstileToken === "string" ? req.turnstileToken : undefined, ip))) return { status: 403, body: { error: "TurnstileFailed" } };
    // per-wallet cooldown: our memory first, then the on-chain FaucetUser
    const known = this.walletNext.get(wallet);
    if (known && now < known) return { status: 429, body: { error: "FaucetCooldown", retryAt: known } };
    if (cfg.faucetCapTotal > 0n && cfg.faucetDripped + cfg.dripAmount > cfg.faucetCapTotal) return { status: 403, body: { error: "FaucetCapReached" } };
    const [faucetUser] = await findFaucetUserPda({ recipient: address(wallet) });
    try {
      const acc = await this.rpc.getAccount(faucetUser);
      if (acc) {
        const fu = decodeFaucetUser(acc);
        if (now < fu.nextDripTs) {
          this.walletNext.set(wallet, fu.nextDripTs);
          return { status: 429, body: { error: "FaucetCooldown", retryAt: fu.nextDripTs } };
        }
      }
    } catch {
      /* the program checks the cooldown anyway */
    }
    if (this.walletLocks.has(wallet)) return { status: 429, body: { error: "RateLimited", message: "a drip for this wallet is in flight" } };
    // reserve a global slot and an IP slot synchronously (before any await), so concurrent
    // requests cannot all pass the caps while earlier drips are still confirming
    this.recent = this.recent.filter((t) => t > now - 3600);
    const cap = this.opts.globalPerHour ?? 30;
    if (this.recent.length >= cap) return { status: 429, body: { error: "RateLimited", retryAt: this.recent[0]! + 3600, message: "the faucet is busy, try again later" } };
    const ipOk = this.ipAllowed(ip, now);
    if (!ipOk.ok) return { status: 429, body: { error: "RateLimited", retryAt: ipOk.retryAt } };
    this.recent.push(now);
    this.walletLocks.add(wallet);
    try {
      const signature = await this.send(wallet as Address, cfg.usdMint as Address);
      const next = now + cfg.dripPeriodSecs;
      this.walletNext.set(wallet, next);
      this.drips += 1;
      return { status: 200, body: { signature, tusd: cfg.dripAmount.toString(), sol: cfg.dripLamports.toString(), nextDripTs: next } };
    } catch (e) {
      // no drip happened: give both slots back (a send that timed out may still land, so it keeps them)
      if (!(e instanceof MaybeLanded)) {
        dropOne(this.recent, now);
        const hits = this.ipHits.get(ip);
        if (hits) dropOne(hits, now);
      }
      const code = customErrorCode((e as RpcError).data ?? (e as Error).message);
      const name = code !== null ? programErrorName(code) : null;
      if (name === "FaucetCooldown") return { status: 429, body: { error: "FaucetCooldown", retryAt: now + cfg.dripPeriodSecs } };
      if (name === "FaucetCapReached") return { status: 403, body: { error: "FaucetCapReached" } };
      // Anchor account-constraint errors (2000-3999), e.g. 3011 AccountNotSystemOwned when the
      // "wallet" is a program or token account: the caller sent an address that is not a plain wallet.
      if (code !== null && code >= 2000 && code < 4000)
        return { status: 400, body: { error: "BadRequest", message: "wallet must be a plain wallet address (owned by the System Program)" } };
      return { status: 500, body: { error: "Internal", message: name ? `program error ${name}` : `faucet transaction failed: ${(e as Error).message}` } };
    } finally {
      this.walletLocks.delete(wallet);
    }
  }

  /** Build, sign, send and confirm the faucet transaction. Returns the signature. */
  private async send(recipient: Address, usdMint: Address): Promise<string> {
    const signer = this.signer!;
    const ix = await getFaucetInstructionAsync({ operator: signer, rentPayer: signer, recipient, usdMint });
    const { blockhash, lastValidBlockHeight } = await this.rpc.getLatestBlockhash();
    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(signer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash as never, lastValidBlockHeight }, m),
      (m) => appendTransactionMessageInstruction(ix, m),
    );
    const tx = await signTransactionMessageWithSigners(msg);
    const sig = getSignatureFromTransaction(tx);
    await this.rpc.sendTransaction(getBase64EncodedWireTransaction(tx));
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 750));
      const st = await this.rpc.getSignatureStatus(sig).catch(() => null);
      if (st?.err) throw new RpcError(`faucet transaction failed on-chain`, -1, st.err);
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    }
    throw new MaybeLanded(`not confirmed in 30 s (signature ${sig})`);
  }

  async operatorLamports(): Promise<bigint | null> {
    if (!this.signer) return null;
    try {
      return await this.rpc.getBalance(this.signer.address);
    } catch {
      return null;
    }
  }
}
