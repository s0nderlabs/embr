// Creates (or updates) the prototype receiver's config + fix PDA on devnet and
// writes the workflow config for the chosen forwarder.
//   bun scripts/setup-receiver.ts --forwarder mock [--owner <hex20>] [--name <hex10>] [--transmitter <pubkey>] [--gpu H100SXM]
//   bun scripts/setup-receiver.ts --forwarder prod --write-only   (config file only, no tx)
//
// Guards (owner, name, transmitter pin): on an EXISTING config an omitted flag KEEPS the stored
// value, so re-running only to add a fix PDA never switches a guard off. To clear one on
// purpose pass `none` (e.g. `--transmitter none` once the Keystone forwarder is in use).
// On the mock forwarder a missing transmitter pin is refused unless --allow-unpinned, because
// the mock checks no signatures: anyone could call it and our forwarder PDA would sign.
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  FORWARDERS, INSTRUCTIONS_SYSVAR, RECEIVER, configPda, connection, fixPda, forwarderAuthority, gpuBytes, hexToBytes, loadKeypair, retry,
} from "./common";

const { values: a } = parseArgs({
  options: {
    forwarder: { type: "string", default: "mock" },
    owner: { type: "string", default: "" },
    name: { type: "string", default: "" },
    gpu: { type: "string", default: "H100SXM" },
    transmitter: { type: "string", default: "" },
    admin: { type: "string", default: "~/.config/embr/keys/embr-admin-devnet.json" },
    "write-only": { type: "boolean", default: false },
    "allow-unpinned": { type: "boolean", default: false },
  },
});
const which = a.forwarder as keyof typeof FORWARDERS;
if (!(which in FORWARDERS)) throw new Error("--forwarder mock|prod");

const DISC = {
  initialize: [175, 175, 109, 31, 13, 152, 155, 237],
  set_expect: [58, 27, 123, 181, 252, 44, 28, 72],
  init_fix: [242, 59, 68, 86, 12, 6, 242, 2],
};

const admin = a["write-only"] ? null : loadKeypair(a.admin!);
const conn = connection();
const auth = forwarderAuthority(which);
const config = configPda();
const fix = fixPda(a.gpu!);

// Config account layout (prototype): disc 8 | admin 32 | forwarder_authority 32 |
// workflow_owner 20 | workflow_name 10 | transmitter 32 | bump 1
const STORED = { owner: [72, 92], name: [92, 102], transmitter: [102, 134] } as const;

/** flag given -> parsed ("none" = zero); flag omitted -> stored value (or zero on a new config) */
const pick = (flag: string, n: number, stored: Buffer | null, parse: (s: string) => Buffer): Buffer => {
  if (flag === "none") return Buffer.alloc(n);
  if (flag) return parse(flag);
  return stored ? Buffer.from(stored) : Buffer.alloc(n);
};
const isZero = (b: Buffer) => b.every((x) => x === 0);

if (admin) {
  const ixs: TransactionInstruction[] = [];
  const cfgInfo = await retry(() => conn.getAccountInfo(config));
  const field = (k: keyof typeof STORED) => (cfgInfo ? cfgInfo.data.subarray(STORED[k][0], STORED[k][1]) : null);
  const owner = pick(a.owner!, 20, field("owner"), (s) => hexToBytes(s, 20));
  const name = pick(a.name!, 10, field("name"), (s) => hexToBytes(s, 10));
  const transmitter = new PublicKey(pick(a.transmitter!, 32, field("transmitter"), (s) => new PublicKey(s).toBuffer()));
  if (which === "mock" && transmitter.equals(PublicKey.default) && !a["allow-unpinned"]) {
    throw new Error("mock forwarder without a transmitter pin lets anyone post a fix: pass --transmitter <pubkey> (or --allow-unpinned)");
  }
  if (!isZero(name) && isZero(owner)) throw new Error("a workflow name check needs an owner check (--owner)");
  console.log(
    `guards: owner=${isZero(owner) ? "off" : "0x" + owner.toString("hex")} name=${isZero(name) ? "off" : name.toString("hex")} ` +
      `transmitter=${transmitter.equals(PublicKey.default) ? "off" : transmitter.toBase58()}${cfgInfo ? " (omitted flags kept from chain)" : ""}`,
  );
  const expectArgs = Buffer.concat([auth.toBuffer(), owner, name, transmitter.toBuffer()]);
  if (!cfgInfo) {
    ixs.push(new TransactionInstruction({
      programId: RECEIVER,
      keys: [
        { pubkey: admin!.publicKey, isSigner: true, isWritable: true },
        { pubkey: config, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([Buffer.from(DISC.initialize), expectArgs]),
    }));
  } else {
    ixs.push(new TransactionInstruction({
      programId: RECEIVER,
      keys: [
        { pubkey: admin!.publicKey, isSigner: true, isWritable: false },
        { pubkey: config, isSigner: false, isWritable: true },
      ],
      data: Buffer.concat([Buffer.from(DISC.set_expect), expectArgs]),
    }));
  }
  if (!(await retry(() => conn.getAccountInfo(fix)))) {
    ixs.push(new TransactionInstruction({
      programId: RECEIVER,
      keys: [
        { pubkey: admin!.publicKey, isSigner: true, isWritable: true },
        { pubkey: config, isSigner: false, isWritable: false },
        { pubkey: fix, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([Buffer.from(DISC.init_fix), gpuBytes(a.gpu!)]),
    }));
  }
  const sig = await retry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [admin!], { commitment: "confirmed" }), 3);
  console.log(`setup tx: ${sig}`);
  console.log(`config=${config.toBase58()} fix=${fix.toBase58()} forwarderAuthority(${which})=${auth.toBase58()}`);
}

const wf = {
  schedule: "0 10 0 * * *",
  chainSelector: "16423721717087811551",
  receiverProgramId: RECEIVER.toBase58(),
  forwarderProgramId: FORWARDERS[which].program,
  forwarderState: FORWARDERS[which].state,
  forwarderAuthority: auth.toBase58(),
  receiverAccounts: [config.toBase58(), fix.toBase58(), INSTRUCTIONS_SYSVAR],
  receiverWritable: [false, true, false],
  gpuId: a.gpu,
  sourceUrl: "https://api.verda.com/v1/instance-types",
  model: "H100",
  dayOffset: -1,
  computeLimit: 200000,
};
const out = new URL(which === "mock" ? "../config.staging.json" : "../config.production.json", import.meta.url);
writeFileSync(out, JSON.stringify(wf, null, 2) + "\n");
console.log(`wrote ${out.pathname}`);
