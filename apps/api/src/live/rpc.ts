// Minimal JSON-RPC client over fetch: primary (Helius) with a fallback endpoint, one retry,
// a request counter for /status, and typed helpers for the calls the live API makes.
// Kept dependency-free so tests can swap `fetch` for recorded responses.

export interface RpcAccount {
  pubkey: string;
  data: Uint8Array;
  owner: string;
  lamports: bigint;
}

export interface RpcOptions {
  url: string;
  fallbackUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  commitment?: "processed" | "confirmed" | "finalized";
}

export class RpcError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

const b64 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "base64"));

export class Rpc {
  readonly opts: RpcOptions;
  /** Requests sent to the primary endpoint since start (an upper bound on credits). */
  requests = 0;
  fallbackRequests = 0;
  lastOkTs = 0;
  lastError: string | null = null;
  private id = 0;

  constructor(opts: RpcOptions) {
    this.opts = opts;
  }

  get commitment() {
    return this.opts.commitment ?? "confirmed";
  }

  private async post(url: string, method: string, params: unknown[]): Promise<unknown> {
    const f = this.opts.fetch ?? fetch;
    const res = await f(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 20_000),
    });
    if (res.status === 429) throw new RpcError(`${method}: HTTP 429`, 429);
    if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`, res.status);
    const j = (await res.json()) as { result?: unknown; error?: { code: number; message: string; data?: unknown } };
    if (j.error) throw new RpcError(`${method}: ${j.error.message}`, j.error.code, j.error.data);
    return j.result;
  }

  /** Call with one retry on the primary, then the fallback. JSON-RPC errors (bad params,
   *  simulation failures) are not retried: they would fail the same way. */
  async call<T = unknown>(method: string, params: unknown[] = [], opts: { noFallback?: boolean } = {}): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        this.requests += 1;
        const r = (await this.post(this.opts.url, method, params)) as T;
        this.lastOkTs = Date.now();
        return r;
      } catch (e) {
        lastErr = e;
        if (e instanceof RpcError && e.code !== undefined && e.code < 0 && e.code !== -32005) throw e; // JSON-RPC error
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
    if (this.opts.fallbackUrl && !opts.noFallback) {
      try {
        this.fallbackRequests += 1;
        const r = (await this.post(this.opts.fallbackUrl, method, params)) as T;
        this.lastOkTs = Date.now();
        return r;
      } catch (e) {
        lastErr = e;
      }
    }
    this.lastError = String((lastErr as Error)?.message ?? lastErr);
    throw lastErr;
  }

  async getSlot(): Promise<number> {
    return this.call<number>("getSlot", [{ commitment: this.commitment }]);
  }

  async getBalance(address: string): Promise<bigint> {
    const r = await this.call<{ value: number }>("getBalance", [address, { commitment: this.commitment }]);
    return BigInt(r.value);
  }

  async getAccount(address: string): Promise<RpcAccount | null> {
    const r = await this.call<{ value: null | { data: [string, string]; owner: string; lamports: number } }>("getAccountInfo", [
      address,
      { encoding: "base64", commitment: this.commitment },
    ]);
    if (!r.value) return null;
    return { pubkey: address, data: b64(r.value.data[0]), owner: r.value.owner, lamports: BigInt(r.value.lamports) };
  }

  async getMultipleAccounts(addresses: string[]): Promise<(RpcAccount | null)[]> {
    const out: (RpcAccount | null)[] = [];
    for (let i = 0; i < addresses.length; i += 100) {
      const chunk = addresses.slice(i, i + 100);
      const r = await this.call<{ value: (null | { data: [string, string]; owner: string; lamports: number })[] }>("getMultipleAccounts", [
        chunk,
        { encoding: "base64", commitment: this.commitment },
      ]);
      r.value.forEach((v, j) => out.push(v ? { pubkey: chunk[j]!, data: b64(v.data[0]), owner: v.owner, lamports: BigInt(v.lamports) } : null));
    }
    return out;
  }

  /** Every account of a program, optionally filtered (memcmp offsets in bytes, bytes base58). */
  async getProgramAccounts(programId: string, filters: unknown[] = []): Promise<RpcAccount[]> {
    const r = await this.call<{ pubkey: string; account: { data: [string, string]; owner: string; lamports: number } }[]>("getProgramAccounts", [
      programId,
      { encoding: "base64", commitment: this.commitment, filters },
    ]);
    return r.map((x) => ({ pubkey: x.pubkey, data: b64(x.account.data[0]), owner: x.account.owner, lamports: BigInt(x.account.lamports) }));
  }

  /** SPL token balances of an owner, by mint (base units). */
  async getTokenBalances(owner: string, tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"): Promise<Map<string, bigint>> {
    const r = await this.call<{ value: { pubkey: string; account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string } } } } } }[] }>(
      "getTokenAccountsByOwner",
      [owner, { programId: tokenProgram }, { encoding: "jsonParsed", commitment: this.commitment }],
    );
    const m = new Map<string, bigint>();
    for (const a of r.value) {
      const info = a.account.data.parsed.info;
      m.set(info.mint, (m.get(info.mint) ?? 0n) + BigInt(info.tokenAmount.amount));
    }
    return m;
  }

  async getSignaturesForAddress(address: string, o: { limit?: number; before?: string; until?: string } = {}): Promise<{ signature: string; slot: number; err: unknown; blockTime: number | null }[]> {
    const cfg: Record<string, unknown> = { limit: o.limit ?? 100, commitment: this.commitment };
    if (o.before) cfg.before = o.before;
    if (o.until) cfg.until = o.until;
    return this.call("getSignaturesForAddress", [address, cfg]);
  }

  async getTransaction(signature: string): Promise<RawTx | null> {
    return this.call<RawTx | null>("getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: this.commitment }]);
  }

  async getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: bigint }> {
    const r = await this.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: this.commitment }]);
    return { blockhash: r.value.blockhash, lastValidBlockHeight: BigInt(r.value.lastValidBlockHeight) };
  }

  async sendTransaction(base64Tx: string): Promise<string> {
    // never send twice through two endpoints: a failure here is reported, not retried elsewhere
    return this.call<string>("sendTransaction", [base64Tx, { encoding: "base64", preflightCommitment: this.commitment, maxRetries: 5 }], { noFallback: true });
  }

  async getSignatureStatus(signature: string): Promise<{ confirmationStatus: string | null; err: unknown } | null> {
    const r = await this.call<{ value: ({ confirmationStatus: string | null; err: unknown } | null)[] }>("getSignatureStatuses", [[signature], { searchTransactionHistory: false }]);
    return r.value[0] ?? null;
  }
}

/** getTransaction(..., {encoding: "json"}) shape (the parts the relay reads). */
export interface RawIx {
  programIdIndex: number;
  accounts: number[];
  data: string; // base58
  stackHeight?: number | null;
}
export interface RawTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string };
}
export interface RawTx {
  slot: number;
  blockTime: number | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: string[];
      instructions: RawIx[];
    };
  };
  meta: null | {
    err: unknown;
    logMessages?: string[] | null;
    innerInstructions?: { index: number; instructions: RawIx[] }[] | null;
    preTokenBalances?: RawTokenBalance[] | null;
    postTokenBalances?: RawTokenBalance[] | null;
    loadedAddresses?: { writable: string[]; readonly: string[] } | null;
  };
}

/** Account keys of a v0 transaction in index order (static keys, then ALT writable, then readonly). */
export function txAccountKeys(tx: RawTx): string[] {
  const la = tx.meta?.loadedAddresses;
  return [...tx.transaction.message.accountKeys, ...(la?.writable ?? []), ...(la?.readonly ?? [])];
}
