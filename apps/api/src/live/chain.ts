// On-chain account decoding for the live API: raw program accounts (base64 bytes from RPC) to
// plain, normalised objects, using the Codama decoders generated from the final IDL.
import {
  AGENT_ALLOWANCE_DISCRIMINATOR,
  APPROVAL_DISCRIMINATOR,
  CONFIG_DISCRIMINATOR,
  EXEC_DISCRIMINATOR,
  FAUCET_USER_DISCRIMINATOR,
  GPU_INDEX_DISCRIMINATOR,
  INTENT_DISCRIMINATOR,
  POSITION_DISCRIMINATOR,
  SERIES_DISCRIMINATOR,
  getAgentAllowanceDecoder,
  getApprovalDecoder,
  getConfigDecoder,
  getFaucetUserDecoder,
  getGpuIndexDecoder,
  getIntentDecoder,
  getPositionDecoder,
  getSeriesDecoder,
} from "@embr/client/src/generated";
import type { BandGrade, FixStatus, GpuId, Side, Writer } from "@embr/client/src/types";
import type { RpcAccount } from "./rpc";

export const DEFAULT_PUBKEY = "11111111111111111111111111111111";
const KNOWN_GPUS = new Set(["H100", "H200", "B200", "dH100", "dH200", "dB200"]);

export const hex = (b: ArrayLike<number>): string => Buffer.from(Uint8Array.from(b as ArrayLike<number>)).toString("hex");
export const ascii = (b: ArrayLike<number>): string => String.fromCharCode(...Array.from(b)).replace(/\0+$/, "");
const optKey = (k: string): string | null => (k === DEFAULT_PUBKEY ? null : k);

export interface ConfigState {
  address: string;
  admin: string;
  usdMint: string;
  faucetOperators: string[];
  creForwarder: string | null;
  dripAmount: bigint;
  dripLamports: bigint;
  dripPeriodSecs: number;
  faucetCapTotal: bigint;
  faucetDripped: bigint;
  phoenixProgram: string;
}

export interface RingFix {
  day: number;
  value: bigint;
  status: FixStatus;
  late: boolean;
  writer: Writer;
  n: number;
  fresh: number;
  postedTs: number;
  evidenceHash: string;
}

export interface GpuState {
  address: string;
  id: GpuId;
  label: string;
  demo: boolean;
  daySecs: number;
  epochTs: number;
  epochDay: number;
  graceSecs: number;
  methodHash: string;
  firstDay: number;
  firstValue: bigint;
  hasFirst: boolean;
  nextDay: number;
  lastValue: bigint;
  posters: string[];
  /** Raw ring slots (96), index = day % 96. Empty slots have postedTs 0 and day 0. */
  ring: RingFix[];
}

export interface SeriesState {
  address: string;
  gpuIndex: string;
  longMint: string;
  shortMint: string;
  vault: string;
  longMarket: string | null;
  shortMarket: string | null;
  month: number;
  startDay: number;
  n: number;
  startTs: number;
  daySecs: number;
  floor: bigint;
  cap: bigint;
  x0: bigint;
  bandGrade: BandGrade;
  methodHash: string;
  k: number;
  s: bigint;
  lastX: bigint;
  nextPositionId: bigint;
}

export interface PositionState {
  address: string;
  series: string;
  owner: string;
  payee: string;
  rentPayer: string;
  id: bigint;
  nonce: bigint;
  side: Side;
  daily: boolean;
  closed: boolean;
  openedK: number;
  q: bigint;
  paid: bigint;
}

export interface IntentState {
  address: string;
  owner: string;
  series: string;
  rentPayer: string;
  nonce: bigint;
  positionNonce: bigint;
  side: Side;
  q: bigint;
  triggerKind: "above" | "below";
  triggerValue: bigint;
  maxPrice: bigint;
  daily: boolean;
  expiry: number;
  createdDay: number;
  escrow: bigint;
}

export interface AllowanceState {
  address: string;
  owner: string;
  agent: string;
  rentPayer: string;
  budget: bigint;
  spent: bigint;
  escrow: bigint;
  capPerTrade: bigint;
  tradesPerDay: number;
  tradesToday: number;
  dayStartTs: number;
  endTs: number;
  createdTs: number;
}

export interface ApprovalState {
  address: string;
  allowance: string;
  series: string;
  rentPayer: string;
  nonce: bigint;
  side: Side;
  q: bigint;
  maxPrice: bigint;
  daily: boolean;
  expiresTs: number;
}

export interface FaucetUserState {
  address: string;
  nextDripTs: number;
  total: bigint;
}

export interface ProgramSnapshot {
  config: ConfigState | null;
  gpus: GpuState[];
  series: SeriesState[];
  positions: PositionState[];
  intents: IntentState[];
  allowances: AllowanceState[];
  approvals: ApprovalState[];
  faucetUsers: FaucetUserState[];
  execFound: boolean;
  unknown: number;
}

const FIX_STATUS: FixStatus[] = ["full", "degraded", "demo", "carried"];
const BAND: BandGrade[] = ["rule", "stale", "seeded"];
const sideOf = (v: number): Side => (v === 0 ? "long" : "short");

const eq8 = (data: Uint8Array, d: ArrayLike<number>): boolean => {
  for (let i = 0; i < 8; i++) if (data[i] !== d[i]) return false;
  return true;
};

export function decodeConfig(a: RpcAccount): ConfigState {
  const c = getConfigDecoder().decode(a.data);
  return {
    address: a.pubkey,
    admin: c.admin,
    usdMint: c.usdMint,
    faucetOperators: c.faucetOperators.filter((x) => x !== DEFAULT_PUBKEY),
    creForwarder: optKey(c.creForwarder),
    dripAmount: c.dripAmount,
    dripLamports: c.dripLamports,
    dripPeriodSecs: c.dripPeriodSecs,
    faucetCapTotal: c.faucetCapTotal,
    faucetDripped: c.faucetDripped,
    phoenixProgram: c.phoenixProgram,
  };
}

/** GpuIndex is zero-copy (repr C). The generated decoder reads the same 5,608-byte layout:
 *  every field is naturally aligned, `pad` closes the 4 bool/u8 bytes before the ring. */
export function decodeGpuIndex(a: RpcAccount): GpuState | null {
  const g = getGpuIndexDecoder().decode(a.data);
  const id = ascii(g.gpuId);
  if (!KNOWN_GPUS.has(id)) return null;
  return {
    address: a.pubkey,
    id: id as GpuId,
    label: ascii(g.label),
    demo: g.demo !== 0,
    daySecs: g.daySecs,
    epochTs: Number(g.epochTs),
    epochDay: g.epochDay,
    graceSecs: g.graceSecs,
    methodHash: hex(g.methodHash),
    firstDay: g.firstDay,
    firstValue: BigInt(g.firstValue),
    hasFirst: g.hasFirst !== 0,
    nextDay: g.nextDay,
    lastValue: BigInt(g.lastValue),
    posters: g.posters.filter((p) => p !== DEFAULT_PUBKEY),
    ring: g.ring.map((f) => ({
      day: f.day,
      value: BigInt(f.value),
      status: FIX_STATUS[f.status] ?? "full",
      late: (f.flags & 1) !== 0,
      writer: (f.flags & 2) !== 0 ? "cre" : "standby",
      n: f.n,
      fresh: f.fresh,
      postedTs: Number(f.postedTs),
      evidenceHash: hex(f.evidenceHash),
    })),
  };
}

export function decodeSeries(a: RpcAccount): SeriesState {
  const s = getSeriesDecoder().decode(a.data);
  return {
    address: a.pubkey,
    gpuIndex: s.gpuIndex,
    longMint: s.longMint,
    shortMint: s.shortMint,
    vault: s.vault,
    longMarket: optKey(s.longMarket),
    shortMarket: optKey(s.shortMarket),
    month: s.month,
    startDay: s.startDay,
    n: s.n,
    startTs: Number(s.startTs),
    daySecs: s.daySecs,
    floor: BigInt(s.floor),
    cap: BigInt(s.cap),
    x0: BigInt(s.x0),
    bandGrade: BAND[s.bandGrade] ?? "rule",
    methodHash: hex(s.methodHash),
    k: s.k,
    s: s.s,
    lastX: BigInt(s.lastX),
    nextPositionId: s.nextPositionId,
  };
}

export function decodePosition(a: RpcAccount): PositionState {
  const p = getPositionDecoder().decode(a.data);
  return {
    address: a.pubkey,
    series: p.series,
    owner: p.owner,
    payee: p.payee,
    rentPayer: p.rentPayer,
    id: p.id,
    nonce: p.nonce,
    side: sideOf(p.side),
    daily: p.daily,
    closed: p.closed,
    openedK: p.openedK,
    q: p.q,
    paid: p.paid,
  };
}

export function decodeIntent(a: RpcAccount): IntentState {
  const i = getIntentDecoder().decode(a.data);
  return {
    address: a.pubkey,
    owner: i.owner,
    series: i.series,
    rentPayer: i.rentPayer,
    nonce: i.nonce,
    positionNonce: i.positionNonce,
    side: sideOf(i.side),
    q: i.q,
    triggerKind: i.triggerKind === 0 ? "above" : "below",
    triggerValue: BigInt(i.triggerValue),
    maxPrice: BigInt(i.maxPrice),
    daily: i.daily,
    expiry: Number(i.expiry),
    createdDay: i.createdDay,
    escrow: i.escrow,
  };
}

export function decodeAllowance(a: RpcAccount): AllowanceState {
  const x = getAgentAllowanceDecoder().decode(a.data);
  return {
    address: a.pubkey,
    owner: x.owner,
    agent: x.agent,
    rentPayer: x.rentPayer,
    budget: x.budget,
    spent: x.spent,
    escrow: x.escrow,
    capPerTrade: x.capPerTrade,
    tradesPerDay: x.tradesPerDay,
    tradesToday: x.tradesToday,
    dayStartTs: Number(x.dayStartTs),
    endTs: Number(x.endTs),
    createdTs: Number(x.createdTs),
  };
}

export function decodeApproval(a: RpcAccount): ApprovalState {
  const x = getApprovalDecoder().decode(a.data);
  return {
    address: a.pubkey,
    allowance: x.allowance,
    series: x.series,
    rentPayer: x.rentPayer,
    nonce: x.nonce,
    side: sideOf(x.side),
    q: x.q,
    maxPrice: BigInt(x.maxPrice),
    daily: x.daily,
    expiresTs: Number(x.expiresTs),
  };
}

export function decodeFaucetUser(a: RpcAccount): FaucetUserState {
  const f = getFaucetUserDecoder().decode(a.data);
  return { address: a.pubkey, nextDripTs: Number(f.nextDripTs), total: f.total };
}

export function emptySnapshot(): ProgramSnapshot {
  return { config: null, gpus: [], series: [], positions: [], intents: [], allowances: [], approvals: [], faucetUsers: [], execFound: false, unknown: 0 };
}

/** Sort every program account into the snapshot by its 8-byte discriminator. An account that
 *  fails to decode is counted in `unknown` and skipped (never takes the whole refresh down). */
export function decodeProgramAccounts(accounts: RpcAccount[]): ProgramSnapshot {
  const s = emptySnapshot();
  for (const a of accounts) {
    try {
      const d = a.data;
      if (d.length < 8) s.unknown += 1;
      else if (eq8(d, SERIES_DISCRIMINATOR)) s.series.push(decodeSeries(a));
      else if (eq8(d, POSITION_DISCRIMINATOR)) s.positions.push(decodePosition(a));
      else if (eq8(d, GPU_INDEX_DISCRIMINATOR)) {
        const g = decodeGpuIndex(a);
        if (g) s.gpus.push(g);
        else s.unknown += 1;
      } else if (eq8(d, INTENT_DISCRIMINATOR)) s.intents.push(decodeIntent(a));
      else if (eq8(d, AGENT_ALLOWANCE_DISCRIMINATOR)) s.allowances.push(decodeAllowance(a));
      else if (eq8(d, APPROVAL_DISCRIMINATOR)) s.approvals.push(decodeApproval(a));
      else if (eq8(d, FAUCET_USER_DISCRIMINATOR)) s.faucetUsers.push(decodeFaucetUser(a));
      else if (eq8(d, CONFIG_DISCRIMINATOR)) s.config = decodeConfig(a);
      else if (eq8(d, EXEC_DISCRIMINATOR)) s.execFound = true;
      else s.unknown += 1;
    } catch {
      s.unknown += 1;
    }
  }
  return s;
}

/** Ring slot for day d (the program's ring[d % 96]); null unless it holds exactly that day. */
export function ringAt(g: GpuState, d: number): RingFix | null {
  const f = g.ring[d % g.ring.length];
  return f && f.day === d && (f.postedTs !== 0 || f.status === "carried") ? f : null;
}

/** Every day the ring still holds, oldest first. */
export function ringDays(g: GpuState): RingFix[] {
  return g.ring.filter((f) => f.postedTs !== 0 || (f.status === "carried" && f.day !== 0)).sort((a, b) => a.day - b.day);
}

/** The newest posted or carried day, or null before the first post. */
export function latestFix(g: GpuState): RingFix | null {
  if (!g.hasFirst || g.nextDay === 0) return null;
  return ringAt(g, g.nextDay - 1);
}
