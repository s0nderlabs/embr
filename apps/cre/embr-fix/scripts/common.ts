// Shared helpers for the host-side scripts (run with bun, never inside CRE).
import { Connection, PublicKey } from "@solana/web3.js";
import { existsSync, readFileSync } from "node:fs";

export const PROGRAM = new PublicKey("embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj");
export const CHAIN_SELECTOR_DEVNET = "16423721717087811551";
export const FILES_BASE = "https://files.embr.s0nderlabs.com";
export const METHOD_HASH = "3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb";

// Chainlink Solana forwarders (docs/CRE.md section 2)
export const FORWARDERS = {
  mock: { program: "7kuEAA3mSC1Tz8gQjnvH7bKFda9xSPRRin9SZbH49cNK", state: "5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7" },
  prod: { program: "CXsKEJcs25TQEYU2e5jZ8QTPE3ffMLZhH6BWHrdcCCB5", state: "8QoomCQyPSkJ8WopJbX9B4HyvrFzziwvJdU8hZE6DCr9" },
} as const;

export const ADDRESSES = new URL("../../../../ops/addresses.devnet.json", import.meta.url).pathname;

/** RPC: EMBR_RPC_URL, else Helius devnet with the key from the Keychain, else public devnet. Never logged. */
export function rpcUrl(): string {
  if (process.env.EMBR_RPC_URL) return process.env.EMBR_RPC_URL;
  const r = Bun.spawnSync(["security", "find-generic-password", "-s", "embr.helius-api-key", "-a", "api-key", "-w"], { stderr: "ignore" });
  const k = r.exitCode === 0 ? r.stdout.toString().trim() : "";
  return k ? `https://devnet.helius-rpc.com/?api-key=${k}` : "https://api.devnet.solana.com";
}

export const connection = () => new Connection(rpcUrl(), "confirmed");

export const forwarderAuthority = (which: keyof typeof FORWARDERS, receiver = PROGRAM): PublicKey =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("forwarder"), new PublicKey(FORWARDERS[which].state).toBuffer(), receiver.toBuffer()],
    new PublicKey(FORWARDERS[which].program),
  )[0];

export const gpuBytes = (id: string): Buffer => {
  const b = Buffer.alloc(8);
  b.write(id.slice(0, 8), "ascii");
  return b;
};

export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM)[0];
export const gpuPda = (id: string) => PublicKey.findProgramAddressSync([Buffer.from("gpu"), gpuBytes(id)], PROGRAM)[0];

export function addresses(): { gpus: Record<string, { address: string; demo?: boolean }> } & Record<string, unknown> {
  if (!existsSync(ADDRESSES)) return { gpus: {} };
  return JSON.parse(readFileSync(ADDRESSES, "utf8"));
}

/** GpuIndex fields the scripts need (zero-copy layout, docs/DESIGN.md + IDL; offsets after the 8-byte discriminator). */
export function decodeGpuIndex(d: Buffer) {
  let o = 8;
  const epochTs = Number(d.readBigInt64LE(o)); o += 8;
  const posters = [new PublicKey(d.subarray(o, o + 32)).toBase58(), new PublicKey(d.subarray(o + 32, o + 64)).toBase58()]; o += 64;
  const methodHash = d.subarray(o, o + 32).toString("hex"); o += 32;
  const gpuId = d.subarray(o, o + 8).toString("latin1").replace(/\0+$/, ""); o += 8;
  o += 16; // label
  const daySecs = d.readUInt32LE(o); o += 4;
  const epochDay = d.readUInt32LE(o); o += 4;
  const graceSecs = d.readUInt32LE(o); o += 4;
  const firstDay = d.readUInt32LE(o); o += 4;
  const firstValue = d.readUInt32LE(o); o += 4;
  const nextDay = d.readUInt32LE(o); o += 4;
  const lastValue = d.readUInt32LE(o); o += 4;
  const demo = d[o]; const hasFirst = d[o + 1]; o += 4;
  const ringAt = o;
  const slot = (day: number) => {
    const s = ringAt + (day % 96) * 56;
    return {
      postedTs: Number(d.readBigInt64LE(s)),
      day: d.readUInt32LE(s + 8),
      value: d.readUInt32LE(s + 12),
      evidenceHash: d.subarray(s + 16, s + 48).toString("hex"),
      status: d[s + 48],
      flags: d[s + 49],
      n: d[s + 50],
      fresh: d[s + 51],
    };
  };
  return { epochTs, posters, methodHash, gpuId, daySecs, epochDay, graceSecs, firstDay, firstValue, nextDay, lastValue, demo, hasFirst, slot };
}
