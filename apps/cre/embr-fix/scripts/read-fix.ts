// Reads an embr GpuIndex from devnet and prints its state and the ring slot of a day.
//   bun scripts/read-fix.ts --gpu dH100 [--day N]     (default day: next_day - 1)
import { parseArgs } from "node:util";
import { connection, decodeGpuIndex, gpuPda } from "./common";

const { values: a } = parseArgs({ options: { gpu: { type: "string", default: "H100" }, day: { type: "string" } } });
const pda = gpuPda(a.gpu!);
const info = await connection().getAccountInfo(pda, "confirmed");
if (!info) throw new Error(`no GpuIndex ${pda.toBase58()}`);
const g = decodeGpuIndex(info.data);
const day = a.day ? Number(a.day) : g.nextDay - 1;
const s = g.slot(day);
const STATUS = ["FULL", "DEGRADED", "DEMO", "CARRIED"];
console.log(JSON.stringify({
  gpuIndex: pda.toBase58(), gpuId: g.gpuId, nextDay: g.nextDay, hasFirst: g.hasFirst, firstDay: g.firstDay, lastValue: g.lastValue,
  daySecs: g.daySecs, epochDay: g.epochDay, methodHash: g.methodHash,
  slot: s.day === day ? { ...s, statusName: STATUS[s.status], cre: (s.flags & 2) !== 0, late: (s.flags & 1) !== 0, postedIso: new Date(s.postedTs * 1000).toISOString() } : `no fix for day ${day} in the ring`,
}, null, 2));
