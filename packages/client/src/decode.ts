// Account decoders for every embr account, SPL token readers, account fetch helpers and
// transaction error decoding to the typed ErrorCode union of types.ts.
//
// Borsh accounts (Config, Series, Position, Intent, AgentAllowance, Approval, FaucetUser, Exec) use
// the Codama decoders after a discriminator check. GpuIndex is zero-copy (bytemuck, repr(C)); it is
// decoded here by explicit byte offsets taken from programs/embr/src/state.rs, and the tests check
// that Codama's sequential decoder agrees with it byte for byte.
import { base58Encode, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@embr/phoenix";
import { address, type Address, type Rpc, type SolanaRpcApi } from "@solana/kit";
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
  getExecDecoder,
  getFaucetUserDecoder,
  getIntentDecoder,
  getPositionDecoder,
  getSeriesDecoder,
  type AgentAllowance,
  type Approval,
  type Config,
  type Exec,
  type FaucetUser,
  type Intent,
  type Position,
  type Series,
} from "./generated";
import { PHOENIX_PROGRAM_ID, PROGRAM_ID } from "./constants";
import { FIX_STATUS, RING, sideFromU8, type FixStatusCode, type RingSlot, type SeriesMath, type SyncWindow } from "./math";
import { gpuIdString } from "./pda";
import type { ErrorCode } from "./types";

export type { AgentAllowance, Approval, Config, Exec, FaucetUser, Intent, Position, Series };

// ---------------------------------------------------------------------------------------------
// Discriminators and identification
// ---------------------------------------------------------------------------------------------

export type EmbrAccountKind =
  | "Config"
  | "GpuIndex"
  | "Series"
  | "Position"
  | "Intent"
  | "AgentAllowance"
  | "Approval"
  | "FaucetUser"
  | "Exec";

// Codama exports discriminators as read-only byte arrays; copy them into plain Uint8Arrays.
const bytes = (d: object) => Uint8Array.from(d as ArrayLike<number>);
const DISCRIMINATORS: Record<EmbrAccountKind, Uint8Array> = {
  Config: bytes(CONFIG_DISCRIMINATOR),
  GpuIndex: bytes(GPU_INDEX_DISCRIMINATOR),
  Series: bytes(SERIES_DISCRIMINATOR),
  Position: bytes(POSITION_DISCRIMINATOR),
  Intent: bytes(INTENT_DISCRIMINATOR),
  AgentAllowance: bytes(AGENT_ALLOWANCE_DISCRIMINATOR),
  Approval: bytes(APPROVAL_DISCRIMINATOR),
  FaucetUser: bytes(FAUCET_USER_DISCRIMINATOR),
  Exec: bytes(EXEC_DISCRIMINATOR),
};

function hasDisc(data: Uint8Array, kind: EmbrAccountKind): boolean {
  const d = DISCRIMINATORS[kind];
  if (data.length < 8) return false;
  for (let i = 0; i < 8; i++) if (data[i] !== d[i]) return false;
  return true;
}

/** Which embr account these bytes are (by the 8-byte Anchor discriminator), or null. */
export function identifyAccount(data: Uint8Array): EmbrAccountKind | null {
  for (const k of Object.keys(DISCRIMINATORS) as EmbrAccountKind[]) if (hasDisc(data, k)) return k;
  return null;
}

export class AccountDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountDecodeError";
  }
}

function need(data: Uint8Array, kind: EmbrAccountKind): void {
  if (!hasDisc(data, kind)) throw new AccountDecodeError(`not a ${kind} account (discriminator)`);
}

// ---------------------------------------------------------------------------------------------
// Borsh accounts (Codama)
// ---------------------------------------------------------------------------------------------

export function decodeConfig(data: Uint8Array): Config {
  need(data, "Config");
  return getConfigDecoder().decode(data);
}
export function decodeSeries(data: Uint8Array): Series {
  need(data, "Series");
  return getSeriesDecoder().decode(data);
}
export function decodePosition(data: Uint8Array): Position {
  need(data, "Position");
  return getPositionDecoder().decode(data);
}
export function decodeIntent(data: Uint8Array): Intent {
  need(data, "Intent");
  return getIntentDecoder().decode(data);
}
export function decodeAgentAllowance(data: Uint8Array): AgentAllowance {
  need(data, "AgentAllowance");
  return getAgentAllowanceDecoder().decode(data);
}
export function decodeApproval(data: Uint8Array): Approval {
  need(data, "Approval");
  return getApprovalDecoder().decode(data);
}
export function decodeFaucetUser(data: Uint8Array): FaucetUser {
  need(data, "FaucetUser");
  return getFaucetUserDecoder().decode(data);
}
export function decodeExec(data: Uint8Array): Exec {
  need(data, "Exec");
  return getExecDecoder().decode(data);
}

// ---------------------------------------------------------------------------------------------
// GpuIndex (zero-copy)
// ---------------------------------------------------------------------------------------------

/**
 * Byte offsets of the GpuIndex account (8-byte discriminator included), repr(C) as in
 * programs/embr/src/state.rs. Field order was chosen there so repr(C) inserts no padding:
 * the ring starts at 168, 8-aligned for Fix (align 8, 56 bytes).
 */
export const GPU_INDEX_LAYOUT = {
  discriminator: 0,
  epochTs: 8, // i64
  posters: 16, // [Pubkey; 2]
  methodHash: 80, // [u8; 32]
  gpuId: 112, // [u8; 8]
  label: 120, // [u8; 16]
  daySecs: 136, // u32
  epochDay: 140,
  graceSecs: 144,
  firstDay: 148,
  firstValue: 152,
  nextDay: 156,
  lastValue: 160,
  demo: 164, // u8
  hasFirst: 165,
  bump: 166,
  pad: 167,
  ring: 168, // [Fix; 96]
  reserved: 168 + 96 * 56, // [u8; 64] at 5544
  size: 5608,
} as const;

/** Offsets inside one Fix (56 bytes). */
export const FIX_LAYOUT = { postedTs: 0, day: 8, value: 12, evidenceHash: 16, status: 48, flags: 49, n: 50, fresh: 51, pad: 52, size: 56 } as const;

export const FLAG_LATE = 1;
export const FLAG_CRE = 2;

export interface FixRecord {
  /** Ring slot index (day % 96). */
  slot: number;
  day: number;
  /** Micro-dollars per GPU-hour. */
  value: number;
  status: number;
  statusName: FixStatusCode | `Unknown(${number})`;
  flags: number;
  late: boolean;
  cre: boolean;
  n: number;
  fresh: number;
  postedTs: bigint;
  evidenceHash: Uint8Array;
  /** False for a never-written slot (day 0 and posted_ts 0). */
  written: boolean;
}

export interface GpuIndexAccount {
  epochTs: bigint;
  posters: [Address, Address];
  methodHash: Uint8Array;
  gpuIdBytes: Uint8Array;
  /** ASCII id ("H100", "dH100"). */
  gpuId: string;
  label: string;
  daySecs: number;
  epochDay: number;
  graceSecs: number;
  firstDay: number;
  firstValue: number;
  nextDay: number;
  lastValue: number;
  demo: boolean;
  hasFirst: boolean;
  bump: number;
  /** All 96 slots in slot order (index = day % 96). */
  ring: FixRecord[];
}

export function decodeGpuIndex(data: Uint8Array): GpuIndexAccount {
  need(data, "GpuIndex");
  const L = GPU_INDEX_LAYOUT;
  if (data.length < L.size) throw new AccountDecodeError(`GpuIndex is ${data.length} bytes, expected ${L.size}`);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (o: number) => dv.getUint32(o, true);
  const key = (o: number) => address(base58Encode(data.subarray(o, o + 32)));
  const ring: FixRecord[] = [];
  for (let i = 0; i < RING; i++) {
    const o = L.ring + i * FIX_LAYOUT.size;
    const status = data[o + FIX_LAYOUT.status]!;
    const flags = data[o + FIX_LAYOUT.flags]!;
    const day = u32(o + FIX_LAYOUT.day);
    const postedTs = dv.getBigInt64(o + FIX_LAYOUT.postedTs, true);
    ring.push({
      slot: i,
      day,
      value: u32(o + FIX_LAYOUT.value),
      status,
      statusName: FIX_STATUS[status] ?? `Unknown(${status})`,
      flags,
      late: (flags & FLAG_LATE) !== 0,
      cre: (flags & FLAG_CRE) !== 0,
      n: data[o + FIX_LAYOUT.n]!,
      fresh: data[o + FIX_LAYOUT.fresh]!,
      postedTs,
      evidenceHash: data.slice(o + FIX_LAYOUT.evidenceHash, o + FIX_LAYOUT.evidenceHash + 32),
      written: day !== 0 || postedTs !== 0n,
    });
  }
  const label = data.slice(L.label, L.label + 16);
  return {
    epochTs: dv.getBigInt64(L.epochTs, true),
    posters: [key(L.posters), key(L.posters + 32)],
    methodHash: data.slice(L.methodHash, L.methodHash + 32),
    gpuIdBytes: data.slice(L.gpuId, L.gpuId + 8),
    gpuId: gpuIdString(data.subarray(L.gpuId, L.gpuId + 8)),
    label: gpuIdString(label),
    daySecs: u32(L.daySecs),
    epochDay: u32(L.epochDay),
    graceSecs: u32(L.graceSecs),
    firstDay: u32(L.firstDay),
    firstValue: u32(L.firstValue),
    nextDay: u32(L.nextDay),
    lastValue: u32(L.lastValue),
    demo: data[L.demo] !== 0,
    hasFirst: data[L.hasFirst] !== 0,
    bump: data[L.bump]!,
    ring,
  };
}

/** The ring as math.ts RingSlots (slot i answers days d with d % 96 == i). */
export function ringSlots(g: GpuIndexAccount): RingSlot[] {
  return g.ring.map((f) => ({ day: f.day, value: f.value }));
}

/** The newest written record (day = nextDay - 1), or null before the first post. */
export function newestFix(g: GpuIndexAccount): FixRecord | null {
  if (!g.hasFirst || g.nextDay === 0) return null;
  const d = g.nextDay - 1;
  const f = g.ring[d % RING]!;
  return f.day === d ? f : null;
}

/** The math part of a Series account (for math.ts and the previews). */
export function seriesMathOf(s: Series): SeriesMath {
  return { n: s.n, floor: BigInt(s.floor), cap: BigInt(s.cap), k: s.k, s: s.s, lastX: BigInt(s.lastX) };
}

/** The sync window of a Series account (for math.sync). */
export function syncWindowOf(s: Series): SyncWindow {
  return { startDay: s.startDay, startTs: s.startTs, daySecs: s.daySecs };
}

// ---------------------------------------------------------------------------------------------
// SPL Token accounts and mints (classic Token program)
// ---------------------------------------------------------------------------------------------

export interface TokenAccountInfo {
  mint: Address;
  owner: Address;
  amount: bigint;
  /** 0 Uninitialized, 1 Initialized, 2 Frozen. */
  state: number;
}

export function decodeTokenAccount(data: Uint8Array): TokenAccountInfo {
  if (data.length < 165) throw new AccountDecodeError(`token account is ${data.length} bytes`);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    mint: address(base58Encode(data.subarray(0, 32))),
    owner: address(base58Encode(data.subarray(32, 64))),
    amount: dv.getBigUint64(64, true),
    state: data[108]!,
  };
}

export interface MintInfo {
  mintAuthority: Address | null;
  supply: bigint;
  decimals: number;
  freezeAuthority: Address | null;
}

export function decodeMint(data: Uint8Array): MintInfo {
  if (data.length < 82) throw new AccountDecodeError(`mint is ${data.length} bytes`);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const opt = (tag: number, o: number) => (dv.getUint32(tag, true) === 1 ? address(base58Encode(data.subarray(o, o + 32))) : null);
  return { mintAuthority: opt(0, 4), supply: dv.getBigUint64(36, true), decimals: data[44]!, freezeAuthority: opt(46, 50) };
}

// ---------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------

export type EmbrRpc = Rpc<SolanaRpcApi>;

export interface RawAccount {
  address: Address;
  owner: Address;
  lamports: bigint;
  data: Uint8Array;
}

function b64(s: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return Uint8Array.from(Buffer.from(s, "base64"));
}

/** One account's raw bytes (null when it does not exist). */
export async function fetchRaw(rpc: EmbrRpc, addr: Address | string, commitment: "processed" | "confirmed" | "finalized" = "confirmed"): Promise<RawAccount | null> {
  const r = await rpc.getAccountInfo(address(addr), { encoding: "base64", commitment }).send();
  if (!r.value) return null;
  return { address: address(addr), owner: r.value.owner, lamports: BigInt(r.value.lamports), data: b64(r.value.data[0]) };
}

/** Many accounts in one or more getMultipleAccounts calls (100 per call), order preserved. */
export async function fetchRawMany(
  rpc: EmbrRpc,
  addrs: (Address | string)[],
  commitment: "processed" | "confirmed" | "finalized" = "confirmed",
): Promise<(RawAccount | null)[]> {
  const out: (RawAccount | null)[] = [];
  for (let i = 0; i < addrs.length; i += 100) {
    const chunk = addrs.slice(i, i + 100).map((a) => address(a));
    const r = await rpc.getMultipleAccounts(chunk, { encoding: "base64", commitment }).send();
    r.value.forEach((v, j) => {
      out.push(v ? { address: chunk[j]!, owner: v.owner, lamports: BigInt(v.lamports), data: b64(v.data[0]) } : null);
    });
  }
  return out;
}

async function fetchDecoded<T>(rpc: EmbrRpc, addr: Address | string, decode: (d: Uint8Array) => T, kind: string): Promise<T> {
  const a = await fetchRaw(rpc, addr);
  if (!a) throw new AccountDecodeError(`${kind} ${addr} does not exist`);
  if (a.owner !== PROGRAM_ID) throw new AccountDecodeError(`${kind} ${addr} is not owned by the embr program`);
  return decode(a.data);
}

export const fetchConfig = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeConfig, "Config");
export const fetchGpuIndex = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeGpuIndex, "GpuIndex");
export const fetchSeries = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeSeries, "Series");
export const fetchPosition = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodePosition, "Position");
export const fetchIntent = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeIntent, "Intent");
export const fetchAgentAllowance = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeAgentAllowance, "AgentAllowance");
export const fetchApproval = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeApproval, "Approval");
export const fetchFaucetUser = (rpc: EmbrRpc, a: Address | string) => fetchDecoded(rpc, a, decodeFaucetUser, "FaucetUser");

/** Token balance of an account (0 when it does not exist). */
export async function fetchTokenBalance(rpc: EmbrRpc, tokenAccount: Address | string): Promise<bigint> {
  const a = await fetchRaw(rpc, tokenAccount);
  return a ? decodeTokenAccount(a.data).amount : 0n;
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/** embr program errors in code order: index i = code 6000 + i (programs/embr/src/error.rs, IDL). */
export const PROGRAM_ERROR_NAMES = [
  "NotAdmin", "NotPoster", "NotForwarder", "BadWorkflow", "BadReport", "DayNotNext", "DayNotEnded",
  "BadValueCount", "ValueOffTick", "ValueOutOfRange", "GraceNotOver", "NotListable", "AnchorsMissing",
  "IndexStartsAfterMonth", "BadBand", "BadMint", "BadMarket", "NotLot", "NotTradeLot", "ZeroAmount",
  "AmountTooLarge", "MonthFinal", "MonthNotFinal", "NotOwner", "PositionClosed", "PositionOpen",
  "InsufficientFunds", "IntentExpired", "IntentNotExpired", "IntentNotTriggered", "FixTooOld",
  "FillIncomplete", "PriceAboveMax", "AllowanceRevoked", "AllowanceExpired", "CapExceeded",
  "TradesPerDayExceeded", "EscrowShort", "ApprovalExpired", "FaucetCooldown", "FaucetCapReached",
  "MathOverflow", "NotFaucetOperator", "BadParams", "BadAccount", "BadSide", "ApprovalNotPending",
  "NotImplemented", "BadHeldMask", "WrongTransmitter", "NotUpgradeAuthority", "ApprovalNotExpired", "BadDate",
] as const satisfies readonly ErrorCode[];

export const PROGRAM_ERROR_BASE = 6000;

/** Program error name for an embr custom code (6000..6052), else null. */
export function programErrorName(code: number): (typeof PROGRAM_ERROR_NAMES)[number] | null {
  return PROGRAM_ERROR_NAMES[code - PROGRAM_ERROR_BASE] ?? null;
}

/** Phoenix NewOrderError: an IOC that cannot fill its minimum (full fill) aborts with this. */
export const PHOENIX_NEW_ORDER_ERROR = 15;
/** Detail for an IOC that could not fill in full: the book does not hold q at the limit price. */
export const PHOENIX_MIN_FILL_DETAIL = "not enough on the book at your price: the Phoenix IOC could not fill in full at the limit";

/** A typed failure from buildAndSend / simulate / the actions. `code` keys the UI copy. */
export class EmbrTxError extends Error {
  code: ErrorCode;
  /** The failing program (base58) when known. */
  program?: string;
  /** Raw custom error number when the failure was a custom program error. */
  programCode?: number;
  /** Top-level instruction index the runtime reported. */
  instructionIndex?: number;
  logs?: string[];
  signature?: string;
  /** Short technical detail (Anchor error name, Phoenix log line, RPC message). */
  detail?: string;
  constructor(code: ErrorCode, message: string, extra: Partial<Omit<EmbrTxError, "code" | "message" | "name">> & { cause?: unknown } = {}) {
    super(message);
    this.name = "EmbrTxError";
    this.code = code;
    Object.assign(this, extra);
  }
}

/** Anchor framework error numbers (< 6000) that mean "an account passed in is wrong or missing". */
function anchorAccountError(n: number): boolean {
  return (n >= 2000 && n < 4000) || n === 3012;
}

interface LogFailure {
  program: string;
  custom?: number;
  text: string;
}

/** The innermost failing program from the logs ("Program X failed: ..." lines come innermost first). */
export function failureFromLogs(logs: readonly string[] | null | undefined): LogFailure | null {
  if (!logs) return null;
  for (const l of logs) {
    const m = /^Program (\w+) failed: (.*)$/.exec(l);
    if (!m) continue;
    const c = /custom program error: 0x([0-9a-fA-F]+)/.exec(m[2]!);
    return { program: m[1]!, custom: c ? parseInt(c[1]!, 16) : undefined, text: m[2]! };
  }
  return null;
}

/** Anchor's own error line ("AnchorError ... Error Code: X. Error Number: N."), if any. */
export function anchorErrorFromLogs(logs: readonly string[] | null | undefined): { name: string; number: number } | null {
  if (!logs) return null;
  for (const l of logs) {
    const m = /Error Code: (\w+)\. Error Number: (\d+)\./.exec(l);
    if (m) return { name: m[1]!, number: Number(m[2]) };
  }
  return null;
}

/** Map one custom error of a known program to an ErrorCode. */
export function mapCustomError(program: string, n: number, logs?: readonly string[] | null): { code: ErrorCode; detail?: string } {
  if (program === PROGRAM_ID) {
    // embr never raises a custom error below 100 (Anchor framework errors start at 100, ours at
    // 6000): a 15 here is Phoenix's IOC min-fill failure bubbling up through an embr CPI
    // (execute_intent, agent_trade, approve_trade) when no logs named Phoenix.
    if (n === PHOENIX_NEW_ORDER_ERROR) return mapCustomError(PHOENIX_PROGRAM_ID, n, logs);
    const name = programErrorName(n);
    if (name) return { code: name };
    const a = anchorErrorFromLogs(logs);
    if (anchorAccountError(n)) return { code: "BadAccount", detail: a ? `anchor ${a.number} ${a.name}` : `anchor ${n}` };
    return { code: "SimulationFailed", detail: a ? `anchor ${a.number} ${a.name}` : `embr custom ${n}` };
  }
  if (program === PHOENIX_PROGRAM_ID) {
    const fill = logs?.some((l) => l.includes("failed to meet minimum fill")) ?? false;
    const matching = logs?.some((l) => l.includes("Encountered error matching order")) ?? false;
    // Custom(15) is Phoenix's generic NewOrderError: an unfillable IOC (the usual case) but also a
    // self-trade Abort when the taker is a resting maker ("Encountered error matching order").
    if (fill || (n === PHOENIX_NEW_ORDER_ERROR && !matching)) return { code: "SlippageTooHigh", detail: PHOENIX_MIN_FILL_DETAIL };
    if (matching) return { code: "PhoenixError", detail: "Phoenix could not match the order (self trade: this wallet has resting orders on the book?)" };
    return { code: "PhoenixError", detail: `phoenix custom ${n}` };
  }
  if (program === TOKEN_PROGRAM_ID) {
    if (n === 1) return { code: "InsufficientFunds", detail: "token: insufficient funds" };
    return { code: "SimulationFailed", detail: `token custom ${n}` };
  }
  if (program === SYSTEM_PROGRAM_ID && n === 1) return { code: "InsufficientFunds", detail: "system: insufficient lamports" };
  return { code: "SimulationFailed", detail: `${program} custom ${n}` };
}

const num = (v: unknown): number => (typeof v === "bigint" ? Number(v) : Number(v));

/**
 * Turn a runtime TransactionError (from simulateTransaction or getSignatureStatuses) into an
 * EmbrTxError. `programIds[i]` = program of top-level instruction i, so an error without logs
 * still names the program. Logs, when present, pin the innermost failing program (CPI).
 */
export function decodeTransactionError(
  err: unknown,
  opts: { programIds?: readonly string[]; logs?: readonly string[] | null; signature?: string } = {},
): EmbrTxError {
  const logs = opts.logs ?? undefined;
  const base = { logs: logs ? [...logs] : undefined, signature: opts.signature };
  if (typeof err === "string") {
    if (err === "BlockhashNotFound") return new EmbrTxError("BlockhashExpired", "blockhash expired", base);
    if (err.startsWith("InsufficientFunds")) return new EmbrTxError("InsufficientFunds", `not enough SOL (${err})`, { ...base, detail: err });
    return new EmbrTxError("SimulationFailed", `transaction failed: ${err}`, { ...base, detail: err });
  }
  if (err && typeof err === "object" && "InstructionError" in err) {
    const [idxRaw, inner] = (err as { InstructionError: [unknown, unknown] }).InstructionError;
    const idx = num(idxRaw);
    const fromLogs = failureFromLogs(logs);
    const topProgram = opts.programIds?.[idx];
    if (inner && typeof inner === "object" && "Custom" in inner) {
      const n = num((inner as { Custom: unknown }).Custom);
      // The runtime reports the top-level index; a CPI failure carries the inner program's code.
      const program = fromLogs?.custom === n ? fromLogs.program : (topProgram ?? fromLogs?.program ?? "unknown");
      const { code, detail } = mapCustomError(program, n, logs);
      return new EmbrTxError(code, `${code} (${detail ?? `custom ${n}`}) in instruction ${idx}`, {
        ...base,
        program,
        programCode: n,
        instructionIndex: idx,
        detail,
      });
    }
    const text = typeof inner === "string" ? inner : JSON.stringify(inner, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const program = fromLogs?.program ?? topProgram;
    let code: ErrorCode = "SimulationFailed";
    if (text === "InsufficientFunds") code = "InsufficientFunds";
    else if (program === PHOENIX_PROGRAM_ID) code = "PhoenixError";
    return new EmbrTxError(code, `${code}: ${text} in instruction ${idx}`, { ...base, program, instructionIndex: idx, detail: text });
  }
  const text = JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  // Object form of a runtime error with data, e.g. {InsufficientFundsForRent: {account_index: 3}}.
  if (err && typeof err === "object" && Object.keys(err).some((k) => k.startsWith("InsufficientFunds")))
    return new EmbrTxError("InsufficientFunds", `not enough SOL (${text})`, { ...base, detail: text });
  return new EmbrTxError("SimulationFailed", `transaction failed: ${text}`, { ...base, detail: text });
}

/** Side helper re-exported for decoded accounts that store side as u8. */
export const sideOf = (u8: number) => sideFromU8(u8);
