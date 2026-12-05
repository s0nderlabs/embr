// Reads the prototype receiver's Fix PDA back from devnet and prints it.
//   bun scripts/read-fix.ts [--gpu H100SXM]
import { parseArgs } from "node:util";
import { configPda, connection, fixPda, retry } from "./common";

const { values: a } = parseArgs({ options: { gpu: { type: "string", default: "H100SXM" } } });
const conn = connection();
const fix = fixPda(a.gpu!);
const info = await retry(() => conn.getAccountInfo(fix));
if (!info) throw new Error(`no fix account ${fix.toBase58()}`);
const d = info.data;
let o = 8; // anchor discriminator
const take = (n: number) => { const b = d.subarray(o, o + n); o += n; return b; };
const gpu = take(8);
const day = d.readUInt32LE(o); o += 4;
const n = d[o]; o += 1;
const values: number[] = [];
for (let i = 0; i < 16; i++) { values.push(d.readUInt32LE(o)); o += 4; }
const evidence = take(32);
const cid = take(32);
const name = take(10);
const owner = take(20);
const reportId = take(2);
const metaLen = d.readUInt16LE(o); o += 2;
const count = d.readUInt32LE(o); o += 4;
const ts = d.readBigInt64LE(o); o += 8;
const slot = d.readBigUInt64LE(o); o += 8;
const civil = (x: number) => new Date(x * 86_400_000).toISOString().slice(0, 10);
const cfg = await retry(() => conn.getAccountInfo(configPda()));
console.log(JSON.stringify({
  fixAccount: fix.toBase58(),
  owner: info.owner.toBase58(),
  gpuId: Buffer.from(gpu).toString("ascii").replace(/\0+$/, ""),
  day, dayDate: civil(day), n,
  values: values.slice(0, n),
  valuesUsd: values.slice(0, n).map((v) => v / 1e6),
  evidenceHash: Buffer.from(evidence).toString("hex"),
  workflowCid: Buffer.from(cid).toString("hex"),
  workflowNameHex: Buffer.from(name).toString("hex"),
  workflowNameAscii: Buffer.from(name).toString("latin1"),
  workflowOwner: "0x" + Buffer.from(owner).toString("hex"),
  reportId: Buffer.from(reportId).toString("hex"),
  metadataLen: metaLen, count,
  postedTs: Number(ts), postedIso: new Date(Number(ts) * 1000).toISOString(), postedSlot: Number(slot),
  configExpect: cfg ? {
    forwarderAuthority: new (await import("@solana/web3.js")).PublicKey(cfg.data.subarray(40, 72)).toBase58(),
    workflowOwner: "0x" + Buffer.from(cfg.data.subarray(72, 92)).toString("hex"),
    workflowNameHex: Buffer.from(cfg.data.subarray(92, 102)).toString("hex"),
    transmitter: new (await import("@solana/web3.js")).PublicKey(cfg.data.subarray(102, 134)).toBase58(),
  } : null,
}, null, 2));
