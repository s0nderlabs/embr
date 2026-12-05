// Pairings: owner -> (fresh agent key, connector token). Only sha256(token) is stored, in
// `${stateDir}/pairings.json` (mode 600, written atomically).
//
// pair(owner) trusts its caller to have checked the owner's signed pairing message (src/proof.ts,
// done in http.ts), so the per-owner cap and pruning only ever touch pairings of a wallet that
// proved itself. A FRESH agent key per pairing still matters: the power of an agent key comes only
// from the owner's own create_allowance(agentPubkey, ...) signature, and re-pairing never hands out
// a token for a key the owner already funded.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deleteAgentKey, generateAgentKey, isBase58Address } from "./keys";

export interface Pairing {
  pairingId: string;
  owner: string;
  agent: string;
  tokenHash: string;
  createdTs: number;
}

export interface PairResult {
  pairingId: string;
  owner: string;
  agentPubkey: string;
  /** Secret connector token; only returned once, inside mcpUrl. */
  token: string;
  mcpUrl: string;
}

export class PairError extends Error {
  constructor(
    public code: "BadRequest" | "RateLimited" | "Internal",
    message: string,
  ) {
    super(message);
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function b64url(b: Uint8Array): string {
  return Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface PairingStoreOptions {
  stateDir: string;
  keysDir: string;
  mcpPublicUrl: string;
  maxPerOwner: number;
  maxPerHour: number;
  /** A pairing younger than this is never pruned (the owner may be signing its pocket now). Default 900 s. */
  graceSecs?: number;
  /** For each agent: true when the allowance ["agent", owner, agent] exists on chain (a funded
   *  pairing is never pruned). One batched lookup per pair call. */
  isFunded: (owner: string, agents: string[]) => Promise<boolean[]>;
  now?: () => number;
}

export class PairingStore {
  private file: string;
  private list: Pairing[] = [];
  private recent: number[] = [];
  private lock: Promise<unknown> = Promise.resolve();

  constructor(private o: PairingStoreOptions) {
    this.file = join(o.stateDir, "pairings.json");
    mkdirSync(o.stateDir, { recursive: true, mode: 0o700 });
    if (existsSync(this.file)) {
      const j = JSON.parse(readFileSync(this.file, "utf8")) as { pairings?: Pairing[] };
      this.list = Array.isArray(j.pairings) ? j.pairings : [];
    }
  }

  private now() {
    return this.o.now ? this.o.now() : Math.floor(Date.now() / 1000);
  }

  private save() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, pairings: this.list }, null, 1), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  /** Serialize writers (pair calls may overlap). */
  private exclusive<T>(f: () => Promise<T>): Promise<T> {
    const run = this.lock.then(f, f);
    this.lock = run.catch(() => undefined);
    return run;
  }

  /** The pairing a connector token belongs to, or null. */
  resolve(token: string): Pairing | null {
    if (!token || token.length < 20 || token.length > 128) return null;
    const h = sha256(token);
    return this.list.find((p) => p.tokenHash === h) ?? null;
  }

  size(): number {
    return this.list.length;
  }

  ofOwner(owner: string): Pairing[] {
    return this.list.filter((p) => p.owner === owner);
  }

  pair(owner: string): Promise<PairResult> {
    if (!isBase58Address(owner)) return Promise.reject(new PairError("BadRequest", "owner must be a base58 address"));
    return this.exclusive(async () => {
      const t = this.now();
      this.recent = this.recent.filter((x) => x > t - 3600);
      if (this.recent.length >= this.o.maxPerHour) throw new PairError("RateLimited", "too many new agent pairings this hour, try again later");
      // Keep at most maxPerOwner pairings: drop the oldest unfunded ones first, never one still
      // inside its grace window (its owner may be signing create_allowance right now).
      const mine = this.ofOwner(owner).sort((a, b) => a.createdTs - b.createdTs);
      let excess = mine.length + 1 - this.o.maxPerOwner;
      if (excess > 0) {
        const grace = this.o.graceSecs ?? 900;
        const old = mine.filter((p) => p.createdTs <= t - grace);
        const funded = old.length ? await this.o.isFunded(owner, old.map((p) => p.agent)) : [];
        for (const [i, p] of old.entries()) {
          if (excess <= 0) break;
          if (funded[i] !== false) continue; // funded, or unknown: keep it
          this.list = this.list.filter((x) => x !== p);
          deleteAgentKey(this.o.keysDir, p.owner, p.agent);
          excess--;
        }
      }
      if (excess > 0) throw new PairError("RateLimited", `this wallet already has ${this.o.maxPerOwner} agent pairings that are funded or brand new; disconnect one or try again later`);
      const { agent } = await generateAgentKey(this.o.keysDir, owner);
      const tok = new Uint8Array(32);
      crypto.getRandomValues(tok);
      const token = b64url(tok);
      const pairingId = `pair_${b64url(crypto.getRandomValues(new Uint8Array(9)))}`;
      this.list.push({ pairingId, owner, agent, tokenHash: sha256(token), createdTs: t });
      this.recent.push(t);
      this.save();
      return { pairingId, owner, agentPubkey: agent, token, mcpUrl: `${this.o.mcpPublicUrl}/${token}` };
    });
  }
}
