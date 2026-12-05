// embr-resolve client: PDAs, instruction builders and decoders for "Will <GPU>'s posted price on
// <day> be above $X?" bet vaults on pm-AMM, resolved by anyone from embr's index.
//
// Plain byte builders (no generated client) so any pm-AMM builder can lift this file. Layouts:
// programs/embr-resolve/src (Link, GpuIndex reader) and pm-AMM's IDL (idls/pm_amm.json).
import {
  AccountRole,
  address,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type Instruction,
} from "@solana/kit";
import { createHash } from "node:crypto";

export const EMBR_RESOLVE = address("res6ZAEgHkdPp7ffkUaGnqS8qcKwxTEmBJ3Xo5YdmSZ");
export const PM_AMM = address("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const EMBR = address("embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj");
export const TOKEN_PROGRAM = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
export const METADATA_PROGRAM = address("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const RENT_SYSVAR = address("SysvarRent111111111111111111111111111111111");

export const OUTCOME = { OPEN: 0, YES: 1, NO: 2 } as const;
export const FIX_STATUS = ["FULL", "DEGRADED", "DEMO", "CARRIED"] as const;

const enc = getAddressEncoder();
const dec = getAddressDecoder();
const te = new TextEncoder();

/** Anchor instruction discriminator: sha256("global:<name>")[..8]. */
export function ixDisc(name: string): Uint8Array {
  return Uint8Array.from(createHash("sha256").update(`global:${name}`).digest().subarray(0, 8));
}

type Seeds = Parameters<typeof getProgramDerivedAddress>[0]["seeds"];
/** PDA from seeds: strings are UTF-8 literals, addresses must be passed already encoded. */
const pda = async (program: Address, seeds: Seeds) => (await getProgramDerivedAddress({ programAddress: program, seeds }))[0];

const u64le = (v: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
};

// ------------------------------------------------------------------------------------ PDAs

export const resolverPda = () => pda(EMBR_RESOLVE, ["pm_resolver"]);
export const linkPda = (betVault: Address) => pda(EMBR_RESOLVE, ["link", enc.encode(betVault)]);
export const betVaultPda = (vaultId: bigint) => pda(PM_AMM, ["bet_vault", u64le(vaultId)]);
export const marketPda = (marketId: bigint) => pda(PM_AMM, ["market", u64le(marketId)]);
export const betPositionPda = (betVault: Address, owner: Address) =>
  pda(PM_AMM, ["bet_position", enc.encode(betVault), enc.encode(owner)]);
export const ata = (owner: Address, mint: Address) =>
  pda(ATA_PROGRAM, [enc.encode(owner), enc.encode(TOKEN_PROGRAM), enc.encode(mint)]);
export const metadataPda = (mint: Address) =>
  pda(METADATA_PROGRAM, ["metadata", enc.encode(METADATA_PROGRAM), enc.encode(mint)]);

/** Every pm-AMM account a bet vault's market uses (all derived from its market_id). */
export async function marketAccounts(betVault: Address, marketId: bigint) {
  const market = await marketPda(marketId);
  const yesMint = await pda(PM_AMM, ["yes_mint", enc.encode(market)]);
  const noMint = await pda(PM_AMM, ["no_mint", enc.encode(market)]);
  return {
    market,
    yesMint,
    noMint,
    marketVault: await pda(PM_AMM, ["vault", enc.encode(market)]),
    lpPosition: await pda(PM_AMM, ["lp", enc.encode(market), enc.encode(betVault)]),
    yesMetadata: await metadataPda(yesMint),
    noMetadata: await metadataPda(noMint),
  };
}

// ---------------------------------------------------------------------------- instructions

type Meta = { address: Address; role: AccountRole };
const w = (a: Address): Meta => ({ address: a, role: AccountRole.WRITABLE });
const r = (a: Address): Meta => ({ address: a, role: AccountRole.READONLY });
const ws = (a: Address): Meta => ({ address: a, role: AccountRole.WRITABLE_SIGNER });
const rs = (a: Address): Meta => ({ address: a, role: AccountRole.READONLY_SIGNER });

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const u8 = (v: number) => Uint8Array.of(v);
const u16 = (v: number) => {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, true);
  return b;
};
const u32 = (v: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
};
const i64 = (v: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, v, true);
  return b;
};
const str = (s: string) => {
  const b = te.encode(s);
  return concat(u32(b.length), b);
};

export interface InitBetVaultArgs {
  authority: Address;
  vaultId: bigint;
  mint: Address;
  name: string;
  commitSecs: bigint;
  marketSecs: bigint;
  minTotal: bigint;
  lpBps: number;
  resolver: Address;
  allowlist?: Address[];
  voidGraceSecs: bigint;
}

/** pm-AMM initialize_bet_vault (the creator pays rent and becomes the vault's authority). */
export async function initBetVaultIx(a: InitBetVaultArgs): Promise<Instruction> {
  if (te.encode(a.name).length < 1 || te.encode(a.name).length > 64) throw new Error("bet vault name must be 1..64 bytes");
  const vault = await betVaultPda(a.vaultId);
  const list = a.allowlist ?? [];
  return {
    programAddress: PM_AMM,
    accounts: [ws(a.authority), w(vault), r(a.mint), w(await ata(vault, a.mint)), r(SYSTEM_PROGRAM), r(TOKEN_PROGRAM), r(ATA_PROGRAM)],
    data: concat(
      ixDisc("initialize_bet_vault"),
      u64le(a.vaultId),
      str(a.name),
      i64(a.commitSecs),
      i64(a.marketSecs),
      u64le(a.minTotal),
      u16(a.lpBps),
      enc.encode(a.resolver) as Uint8Array,
      u32(list.length),
      ...list.map((x) => enc.encode(x) as Uint8Array),
      i64(a.voidGraceSecs),
    ),
  } as Instruction;
}

/** pm-AMM bet_commit. side: 0 = YES, 1 = NO (Borsh enum index). */
export async function betCommitIx(who: Address, betVault: Address, mint: Address, side: 0 | 1, amount: bigint): Promise<Instruction> {
  return {
    programAddress: PM_AMM,
    accounts: [
      ws(who),
      w(betVault),
      w(await ata(betVault, mint)),
      w(await ata(who, mint)),
      w(await betPositionPda(betVault, who)),
      r(SYSTEM_PROGRAM),
      r(TOKEN_PROGRAM),
    ],
    data: concat(ixDisc("bet_commit"), u8(side), u64le(amount)),
  } as Instruction;
}

/** pm-AMM launch_bet_vault (authority or resolver pays; ~560k CU, set a CU limit). */
export async function launchBetVaultIx(payer: Address, betVault: Address, mint: Address, marketId: bigint): Promise<Instruction> {
  const m = await marketAccounts(betVault, marketId);
  return {
    programAddress: PM_AMM,
    accounts: [
      ws(payer),
      w(betVault),
      w(m.market),
      r(mint),
      w(m.yesMint),
      w(m.noMint),
      w(m.marketVault),
      w(await ata(betVault, mint)),
      w(m.lpPosition),
      w(m.yesMetadata),
      w(m.noMetadata),
      r(METADATA_PROGRAM),
      r(SYSTEM_PROGRAM),
      r(TOKEN_PROGRAM),
      r(RENT_SYSVAR),
    ],
    data: concat(ixDisc("launch_bet_vault"), u64le(marketId)),
  } as Instruction;
}

/** pm-AMM settle_bet_vault (permissionless, once, after resolution). */
export async function settleBetVaultIx(signer: Address, betVault: Address, mint: Address, marketId: bigint): Promise<Instruction> {
  const m = await marketAccounts(betVault, marketId);
  return {
    programAddress: PM_AMM,
    accounts: [rs(signer), w(betVault), w(m.market), w(m.marketVault), w(await ata(betVault, mint)), w(m.lpPosition), r(TOKEN_PROGRAM)],
    data: ixDisc("settle_bet_vault"),
  } as Instruction;
}

/** pm-AMM claim_bet (each staker claims their own share). */
export async function claimBetIx(who: Address, betVault: Address, mint: Address): Promise<Instruction> {
  return {
    programAddress: PM_AMM,
    accounts: [ws(who), w(betVault), w(await ata(betVault, mint)), w(await ata(who, mint)), w(await betPositionPda(betVault, who)), r(TOKEN_PROGRAM)],
    data: ixDisc("claim_bet"),
  } as Instruction;
}

/** embr-resolve link: the vault's authority records the question, before any stake. */
export async function linkIx(a: {
  creator: Address;
  rentPayer: Address;
  betVault: Address;
  gpuIndex: Address;
  day: number;
  strike: number;
  yesIfAbove: boolean;
}): Promise<Instruction> {
  return {
    programAddress: EMBR_RESOLVE,
    accounts: [
      rs(a.creator),
      ws(a.rentPayer),
      r(a.betVault),
      r(a.gpuIndex),
      r(await resolverPda()),
      w(await linkPda(a.betVault)),
      r(SYSTEM_PROGRAM),
    ],
    data: concat(ixDisc("link"), u32(a.day), u32(a.strike), u8(a.yesIfAbove ? 1 : 0)),
  } as Instruction;
}

/** embr-resolve resolve: anyone, once embr has posted the day. */
export async function resolveIx(cranker: Address, betVault: Address, gpuIndex: Address, market: Address): Promise<Instruction> {
  return {
    programAddress: EMBR_RESOLVE,
    accounts: [
      rs(cranker),
      w(await linkPda(betVault)),
      r(gpuIndex),
      r(betVault),
      w(market),
      r(await resolverPda()),
      r(PM_AMM),
    ],
    data: ixDisc("resolve"),
  } as Instruction;
}

/** SPL associated token account, idempotent create. */
export async function createAtaIx(payer: Address, owner: Address, mint: Address): Promise<Instruction> {
  return {
    programAddress: ATA_PROGRAM,
    accounts: [ws(payer), w(await ata(owner, mint)), r(owner), r(mint), r(SYSTEM_PROGRAM), r(TOKEN_PROGRAM)],
    data: u8(1),
  } as Instruction;
}

/** SPL token transfer (classic program, instruction 3). */
export function tokenTransferIx(from: Address, to: Address, owner: Address, amount: bigint): Instruction {
  return {
    programAddress: TOKEN_PROGRAM,
    accounts: [w(from), w(to), rs(owner)],
    data: concat(u8(3), u64le(amount)),
  } as Instruction;
}

/** System transfer (instruction 2). */
export function solTransferIx(from: Address, to: Address, lamports: bigint): Instruction {
  return {
    programAddress: SYSTEM_PROGRAM,
    accounts: [ws(from), w(to)],
    data: concat(u32(2), u64le(lamports)),
  } as Instruction;
}

// ------------------------------------------------------------------------------- decoders

const dv = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);

export interface GpuIndexView {
  gpuId: string;
  daySecs: number;
  epochTs: number;
  epochDay: number;
  graceSecs: number;
  firstDay: number;
  nextDay: number;
  lastValue: number;
  hasFirst: boolean;
}

/** embr GpuIndex header (zero-copy layout, docs/DESIGN.md section 4). */
export function decodeGpuIndex(d: Uint8Array): GpuIndexView {
  if (d.length !== 5_608) throw new Error(`not a GpuIndex (${d.length} bytes)`);
  const v = dv(d);
  return {
    gpuId: new TextDecoder().decode(d.subarray(112, 120)).replace(/\0+$/, ""),
    epochTs: Number(v.getBigInt64(8, true)),
    daySecs: v.getUint32(136, true),
    epochDay: v.getUint32(140, true),
    graceSecs: v.getUint32(144, true),
    firstDay: v.getUint32(148, true),
    nextDay: v.getUint32(156, true),
    lastValue: v.getUint32(160, true),
    hasFirst: d[165] !== 0,
  };
}

/** The ring record of `day` (or null when that slot holds another day). */
export function decodeFix(d: Uint8Array, day: number) {
  const o = 168 + (day % 96) * 56;
  const v = dv(d);
  if (v.getUint32(o + 8, true) !== day) return null;
  return {
    day,
    value: v.getUint32(o + 12, true),
    status: d[o + 48]!,
    flags: d[o + 49]!,
    evidenceHash: Buffer.from(d.subarray(o + 16, o + 48)).toString("hex"),
  };
}

export const dayStart = (g: GpuIndexView, day: number) => g.epochTs + (day - g.epochDay) * g.daySecs;
export const dayOf = (g: GpuIndexView, t: number) => g.epochDay + Math.floor((t - g.epochTs) / g.daySecs);

export interface LinkView {
  kind: number;
  target: Address;
  creator: Address;
  rentPayer: Address;
  gpuIndex: Address;
  gpuId: string;
  day: number;
  strike: number;
  yesIfAbove: boolean;
  createdTs: number;
  resolved: boolean;
  outcome: number;
  fixValue: number;
  fixStatus: number;
  fixFlags: number;
  fixEvidenceHash: string;
  resolvedTs: number;
  resolvedBy: Address;
  market: Address;
}

export const LINK_DISCRIMINATOR = [90, 57, 179, 207, 13, 91, 161, 190];
export const LINK_SIZE = 339;

/** embr-resolve Link (Borsh, packed; offsets after the 8-byte discriminator). */
export function decodeLink(d: Uint8Array): LinkView {
  if (d.length !== LINK_SIZE || LINK_DISCRIMINATOR.some((b, i) => d[i] !== b)) throw new Error("not a Link account");
  const v = dv(d);
  const key = (o: number) => dec.decode(d.subarray(o, o + 32));
  return {
    kind: d[8]!,
    target: key(9),
    creator: key(41),
    rentPayer: key(73),
    gpuIndex: key(105),
    gpuId: new TextDecoder().decode(d.subarray(137, 145)).replace(/\0+$/, ""),
    day: v.getUint32(145, true),
    strike: v.getUint32(149, true),
    yesIfAbove: d[153] !== 0,
    createdTs: Number(v.getBigInt64(154, true)),
    resolved: d[162] !== 0,
    outcome: d[163]!,
    fixValue: v.getUint32(164, true),
    fixStatus: d[168]!,
    fixFlags: d[169]!,
    fixEvidenceHash: Buffer.from(d.subarray(170, 202)).toString("hex"),
    resolvedTs: Number(v.getBigInt64(202, true)),
    resolvedBy: key(210),
    market: key(242),
  };
}

/** pm-AMM BetVault fields the demo needs (Borsh, packed). */
export function decodeBetVault(d: Uint8Array) {
  const v = dv(d);
  return {
    authority: dec.decode(d.subarray(8, 40)),
    resolver: dec.decode(d.subarray(40, 72)),
    vaultId: v.getBigUint64(72, true),
    collateralMint: dec.decode(d.subarray(80, 112)),
    commitEndTs: Number(v.getBigInt64(176, true)),
    marketEndTs: Number(v.getBigInt64(184, true)),
    yesTotal: v.getBigUint64(192, true),
    noTotal: v.getBigUint64(200, true),
    commitCount: v.getUint32(208, true),
    launched: d[481] !== 0,
    market: dec.decode(d.subarray(484, 516)),
    winningSide: d[516]!,
    settled: d[517] !== 0,
  };
}

/** The rule embr-resolve applies on-chain. Equal to the strike is NO for both question shapes. */
export const outcomeYes = (value: number, strike: number, yesIfAbove: boolean) => (yesIfAbove ? value > strike : value < strike);
