// Server-held agent keys: one fresh ed25519 keypair per pairing, written once as a solana-keygen
// style JSON array (32-byte seed + 32-byte public key) with mode 600. The secret is never printed
// or returned; only the public key leaves this module.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  createKeyPairFromPrivateKeyBytes,
  createKeyPairSignerFromBytes,
  getAddressEncoder,
  getAddressFromPublicKey,
  isAddress,
  type Address,
  type KeyPairSigner,
} from "@solana/kit";

/** A real 32-byte base58 address (kit's isAddress). The one address check of this package. */
export const isBase58Address = (s: unknown): s is Address => typeof s === "string" && isAddress(s);

/** Path of the key file of `agent` paired for `owner`. Both must be addresses (no path tricks). */
export function agentKeyPath(dir: string, owner: string, agent: string): string {
  if (!isBase58Address(owner) || !isBase58Address(agent)) throw new Error("owner and agent must be base58 addresses");
  return join(dir, owner, `${agent}.json`);
}

/**
 * Write a fresh keypair to a file chosen from its address (solana-keygen JSON: 32-byte seed +
 * 32-byte public key; exclusive create, mode 600) and return the address. The only key writer:
 * agent keys and scripts/keygen.ts both go through it.
 */
export async function writeNewKeyFile(pathOf: (address: Address) => string): Promise<{ address: Address; path: string }> {
  const seed = new Uint8Array(32);
  const bytes = new Uint8Array(64);
  try {
    crypto.getRandomValues(seed);
    const kp = await createKeyPairFromPrivateKeyBytes(seed, false);
    const address = await getAddressFromPublicKey(kp.publicKey);
    bytes.set(seed, 0);
    bytes.set(getAddressEncoder().encode(address), 32);
    const path = pathOf(address);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(Array.from(bytes)), { mode: 0o600, flag: "wx" });
    chmodSync(path, 0o600);
    return { address, path };
  } finally {
    seed.fill(0);
    bytes.fill(0);
  }
}

/** Generate a new agent keypair for `owner` and return its address. */
export async function generateAgentKey(dir: string, owner: string): Promise<{ agent: Address; path: string }> {
  if (!isBase58Address(owner)) throw new Error("owner must be a base58 address");
  const { address, path } = await writeNewKeyFile((a) => agentKeyPath(dir, owner, a));
  return { agent: address, path };
}

const cache = new Map<string, Promise<KeyPairSigner>>();

/** Load a keypair file as a signer (cached). Throws if missing or if its public half is wrong. */
export function loadKeyFile(path: string): Promise<KeyPairSigner> {
  let p = cache.get(path);
  if (!p) {
    p = (async () => {
      if (!existsSync(path)) throw new Error(`key file missing: ${path}`);
      const bytes = Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]);
      try {
        return await createKeyPairSignerFromBytes(bytes);
      } finally {
        bytes.fill(0);
      }
    })();
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p;
}

export async function loadAgentSigner(dir: string, owner: string, agent: string): Promise<KeyPairSigner> {
  const s = await loadKeyFile(agentKeyPath(dir, owner, agent));
  if (s.address !== agent) throw new Error("agent key file does not match its name");
  return s;
}

/** Delete the key of an unfunded pairing (dropped by pruning). */
export function deleteAgentKey(dir: string, owner: string, agent: string): void {
  const path = agentKeyPath(dir, owner, agent);
  cache.delete(path);
  rmSync(path, { force: true });
}
