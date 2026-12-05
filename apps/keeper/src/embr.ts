// embr program helpers on top of the Codama client: PDAs, decoders, account scans.
import { address, getAddressEncoder, getBase58Decoder, type Address, type Instruction } from "@solana/kit";
import * as g from "@embr/client/src/generated/index.ts";
import { math } from "@embr/client";
import { type PhoenixInstruction } from "@embr/phoenix";
import { getAccount, getAccounts, retry, rpc } from "./chain";

export { g };
export const PROGRAM = g.EMBR_PROGRAM_ADDRESS;

/** gpu_id bytes: 8-byte ASCII, zero padded (DESIGN 4). */
export function gpuIdBytes(id: string): Uint8Array {
  const e = new TextEncoder().encode(id);
  if (e.length === 0 || e.length > 8) throw new Error(`bad gpu id ${id}`);
  const out = new Uint8Array(8);
  out.set(e);
  return out;
}

export function fixedAscii(s: string, n: number): Uint8Array {
  const e = new TextEncoder().encode(s);
  if (e.length > n) throw new Error(`"${s}" longer than ${n} bytes`);
  const out = new Uint8Array(n);
  out.set(e);
  return out;
}

export const hexBytes = (hex: string): Uint8Array => {
  if (!/^([0-9a-f]{2})*$/i.test(hex)) throw new Error("bad hex");
  return Uint8Array.from(hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
};
export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export async function configPda(): Promise<Address> {
  return (await g.findConfigPda())[0];
}
export async function gpuPda(id: string): Promise<Address> {
  return (await g.findGpuIndexPda({ gpuId: gpuIdBytes(id) }))[0];
}
export async function seriesPda(gpu: string, month: number): Promise<Address> {
  return (await g.findSeriesPda({ gpuIndex: address(gpu), month }))[0];
}
export async function vaultPda(series: string): Promise<Address> {
  return (await g.findVaultPda({ series: address(series) }))[0];
}
export async function positionPda(series: string, owner: string, nonce: bigint): Promise<Address> {
  return (await g.findPositionPda({ series: address(series), owner: address(owner), nonce }))[0];
}

export async function fetchConfig() {
  const a = await getAccount(await configPda());
  return a ? g.getConfigDecoder().decode(a.data) : null;
}
export async function fetchGpu(id: string) {
  const a = await getAccount(await gpuPda(id));
  return a ? g.getGpuIndexDecoder().decode(a.data) : null;
}
export async function fetchGpuAt(addr: string) {
  const a = await getAccount(addr);
  return a ? g.getGpuIndexDecoder().decode(a.data) : null;
}
/** Several GpuIndex accounts in one getMultipleAccounts call, keyed by address. */
export async function fetchGpusAt(addrs: string[]): Promise<Map<string, g.GpuIndex | null>> {
  const accts = await getAccounts(addrs);
  return new Map(addrs.map((a, i) => [a, accts[i] ? g.getGpuIndexDecoder().decode(accts[i]!.data) : null]));
}
export async function fetchSeries(addr: string) {
  const a = await getAccount(addr);
  return a ? g.getSeriesDecoder().decode(a.data) : null;
}
export type GpuIndex = g.GpuIndex;
export type Series = g.Series;
export type Position = g.Position;
export type Intent = g.Intent;

export const clockOf = (gi: GpuIndex): math.Clock => ({ epochTs: gi.epochTs, epochDay: gi.epochDay, daySecs: gi.daySecs });
export const ringOf = (gi: GpuIndex) => math.ringFromSlots(gi.ring.map((f) => ({ day: f.day, value: f.value })));
export const seriesMathOf = (s: Series) => math.seriesMath({ n: s.n, floor: s.floor, cap: s.cap, k: s.k, s: s.s, lastX: s.lastX });

/** The series state after a sync at `now` (what claim_many will see on-chain). */
export function syncedState(s: Series, gi: GpuIndex, now: number): math.SeriesMath {
  return math.sync(seriesMathOf(s), { startDay: s.startDay, startTs: s.startTs, daySecs: s.daySecs }, now, 255, ringOf(gi)).series;
}

/** Newest posted fix of an index, or null. */
export function newestFix(gi: GpuIndex): { day: number; value: number; status: number } | null {
  if (!gi.hasFirst) return null;
  const d = gi.nextDay - 1;
  const f = gi.ring[d % math.RING]!;
  return f.day === d ? { day: f.day, value: f.value, status: f.status } : null;
}

const b58 = getBase58Decoder();

/** All program accounts of one type (discriminator + extra memcmp filters), decoded. */
async function scan<T>(
  disc: Uint8Array,
  size: number,
  decode: (d: Uint8Array) => T,
  memcmps: { offset: number; bytes: Uint8Array }[] = [],
): Promise<{ address: string; data: T }[]> {
  const filters: any[] = [
    { dataSize: BigInt(size) },
    { memcmp: { offset: 0n, bytes: b58.decode(disc), encoding: "base58" } },
    ...memcmps.map((m) => ({ memcmp: { offset: BigInt(m.offset), bytes: b58.decode(m.bytes), encoding: "base58" } })),
  ];
  const r: any = await retry(() =>
    rpc().getProgramAccounts(PROGRAM, { encoding: "base64", commitment: "confirmed", filters } as any).send(),
  );
  const list: any[] = Array.isArray(r) ? r : (r.value ?? []);
  return list.map((x) => ({
    address: String(x.pubkey),
    data: decode(Uint8Array.from(Buffer.from(x.account.data[0], "base64"))),
  }));
}

const addressToBytes = (a: string) => getAddressEncoder().encode(address(a)) as Uint8Array;

/** Open positions of a series (offset 8 = series, 154 = closed). */
export async function openPositions(series: string) {
  return scan(g.POSITION_DISCRIMINATOR as Uint8Array, g.getPositionSize(), (d) => g.getPositionDecoder().decode(d), [
    { offset: 8, bytes: addressToBytes(series) },
    { offset: 154, bytes: Uint8Array.of(0) },
  ]);
}

/** Every live Intent account. */
export async function allIntents() {
  return scan(g.INTENT_DISCRIMINATOR as Uint8Array, g.getIntentSize(), (d) => g.getIntentDecoder().decode(d));
}

/** Every Series of one GpuIndex (offset 8 = gpu_index). */
export async function seriesOf(gpu: string) {
  return scan(g.SERIES_DISCRIMINATOR as Uint8Array, g.getSeriesSize(), (d) => g.getSeriesDecoder().decode(d), [
    { offset: 8, bytes: addressToBytes(gpu) },
  ]);
}

export { getAccounts };

/** @embr/phoenix instruction (plain strings) to a kit Instruction. */
export function kitIx(ix: PhoenixInstruction): Instruction {
  return {
    programAddress: address(ix.programAddress),
    accounts: ix.accounts.map((a) => ({ address: address(a.address), role: a.role })),
    data: ix.data,
  } as Instruction;
}
