// Shared helpers for the ops scripts (run with bun on the host, never inside CRE).
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

export const RPC = process.env.SOLANA_RPC ?? "https://api.devnet.solana.com";
export const RECEIVER = new PublicKey("8DqKWo8ihN85eKCWXMK9M3evbWS1yoohTRy33oPXs3G5");

// Chainlink Solana forwarders (docs.chain.link/cre/guides/workflow/using-solana-client/forwarder-directory-ts)
export const FORWARDERS = {
  // used by `cre workflow simulate` (no DON signature check)
  mock: { program: "7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK", state: "5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7" },
  // live Keystone forwarder on devnet (deployed workflows)
  prod: { program: "CXsKEJcs25TQEYU2e5jZ8QTPE3ffMLZhH6BWHrdcCCB5", state: "8QoomCQyPSkJ8WopJbX9B4HyvrFzziwvJdU8hZE6DCr9" },
} as const;

export const INSTRUCTIONS_SYSVAR = "Sysvar1nstructions1111111111111111111111111";

export const connection = () => new Connection(RPC, "confirmed");

export const loadKeypair = (path: string): Keypair =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path.replace(/^~/, homedir()), "utf8"))));

export const forwarderAuthority = (which: keyof typeof FORWARDERS, receiver = RECEIVER): PublicKey =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("forwarder"), new PublicKey(FORWARDERS[which].state).toBuffer(), receiver.toBuffer()],
    new PublicKey(FORWARDERS[which].program),
  )[0];

export const gpuBytes = (id: string): Buffer => {
  const b = Buffer.alloc(8);
  b.write(id.slice(0, 8), "ascii");
  return b;
};

export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("cfg")], RECEIVER)[0];
export const fixPda = (gpu: string) => PublicKey.findProgramAddressSync([Buffer.from("fix"), gpuBytes(gpu)], RECEIVER)[0];

export async function retry<T>(f: () => Promise<T>, tries = 5): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await f();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw last;
}

export const hexToBytes = (h: string, n: number): Buffer => {
  const s = h.replace(/^0x/, "");
  if (s.length !== 2 * n) throw new Error(`want ${n} bytes hex, got ${s.length / 2}`);
  return Buffer.from(s, "hex");
};
