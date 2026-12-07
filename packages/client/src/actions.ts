// User actions: one v0 transaction each (docs/CONTRACT.md section 3).
//
// Every action has two forms:
//   xxxInstructions(ctx, params) -> { instructions, created? }   (build only; simulate() it, test it)
//   xxx(ctx, params)             -> { signature, venue: "phoenix", created? }   (buildAndSend)
// ATAs are created idempotently first, nonces are picked inside (override with `nonce`), and
// rent_payer = the signer. Amounts are base units / micro-dollars as bigint, number or decimal
// string. Phoenix amounts must be multiples of TRADE_LOT (10_000 = 0.01 token).
//
// Mock mode: pass `mock: { api }` (VITE_EMBR_MOCK=1) and the action POSTs to /v1/mock/action
// instead of touching the chain, returning the mock's fake signature.
import {
  buildUserBuy,
  buildUserSell,
  cancelAllOrders as phxCancelAll,
  cancelMultipleOrdersById as phxCancelByIds,
  decodeMarket,
  decodeOrders,
  getSeatAddress,
  getSeatManagerAddress,
  placeLimitOrder as phxPlaceLimit,
  Side as PhxSide,
  smClaimSeat,
  walkBook,
  withdrawFunds as phxWithdraw,
  type MarketHeader,
} from "@embr/phoenix";
import { AccountRole, address, type Address, type Instruction } from "@solana/kit";
import { createApi, EmbrApiError } from "./api";
import {
  decodeAgentAllowance,
  decodeApproval,
  decodeConfig,
  decodeIntent,
  decodePosition,
  decodeSeries,
  EmbrTxError,
  fetchRawMany,
  sideOf,
  type Config,
  type EmbrRpc,
  type Series,
} from "./decode";
import {
  getApproveTradeInstructionAsync,
  getCancelIntentInstructionAsync,
  getClaimInstructionAsync,
  getClaimManyInstructionAsync,
  getCreateAllowanceInstructionAsync,
  getCreateIntentInstructionAsync,
  getMintPairInstructionAsync,
  getReclaimPositionRentInstruction,
  getRedeemPairInstructionAsync,
  getRevokeAllowanceInstructionAsync,
  getSetPayoutInstruction,
  getSettleInstructionAsync,
  getStreamOutInstructionAsync,
  getSyncInstruction,
  getUnstreamInstructionAsync,
  getUpdateAllowanceInstructionAsync,
} from "./generated";
import { big as mathBig, checkQ, checkTradeQ as mathCheckTradeQ, EmbrMathError, LOT, SIDE_U8, TICK, TRADE_LOT, type MathErrorCode, type Side } from "./math";
import { allowancePda, ata, configPda, intentPda, marketForSide, mintForSide, positionPda, randomNonce } from "./pda";
import { sellableQ } from "./previews";
import { buildAndSend, createAtaIdempotentIx, fromPhoenix, type SendOptions, type SendResult, type TxContext } from "./tx";
import type { FaucetResponse, MockAction, TriggerKind, Venue } from "./types";

export type Amount = bigint | number | string;

const MATH_MESSAGES: Partial<Record<MathErrorCode, string>> = {
  ZeroAmount: "amount must be positive",
  AmountTooLarge: "amount is too large",
  NotLot: `amount must be a multiple of ${LOT}`,
  NotTradeLot: `amount must be a multiple of ${TRADE_LOT} (0.01 token) to trade on Phoenix`,
  MathOverflow: "amount is out of range",
};

/** Run a math.ts helper and turn its EmbrMathError / RangeError into a typed EmbrTxError. */
function typed<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof EmbrMathError) throw new EmbrTxError(e.code, MATH_MESSAGES[e.code] ?? e.code, { cause: e });
    if (e instanceof RangeError) throw new EmbrTxError("BadParams", e.message, { cause: e });
    throw e;
  }
}

/** Strict integer input (math.big: safe integers, plain decimal strings), typed errors. */
const big = (v: Amount): bigint => typed(() => mathBig(v));

export interface ActionContext extends TxContext {
  /** Mock mode: actions call POST /v1/mock/action on this API instead of the chain. */
  mock?: { api: ReturnType<typeof createApi> };
  send?: SendOptions;
}

export interface ActionResult {
  signature: string;
  venue: Venue;
  /** Address created by the action (Position, Intent, AgentAllowance), when any. */
  created?: string;
  /** Details from buildAndSend (absent in mock mode). */
  tx?: SendResult;
}

export interface BuiltAction {
  instructions: Instruction[];
  created?: Address;
}

// ---------------------------------------------------------------------------------------------
// Shared lookups (one config fetch per rpc)
// ---------------------------------------------------------------------------------------------

const configCache = new WeakMap<object, Promise<Config>>();

/** The program Config (usd mint, phoenix program), cached per rpc object. */
export function loadConfig(rpc: EmbrRpc): Promise<Config> {
  let p = configCache.get(rpc);
  if (!p) {
    p = (async () => {
      const [raw] = await fetchRawMany(rpc, [configPda().address]);
      if (!raw) throw new EmbrTxError("BadAccount", "embr Config account not found (program not initialized?)");
      return decodeConfig(raw.data);
    })();
    p.catch(() => configCache.delete(rpc));
    configCache.set(rpc, p);
  }
  return p;
}

async function loadAccounts(rpc: EmbrRpc, addrs: (Address | string)[], what: string): Promise<Uint8Array[]> {
  const raws = await fetchRawMany(rpc, addrs);
  return raws.map((r, i) => {
    if (!r) throw new EmbrTxError("BadAccount", `${what}: account ${addrs[i]} does not exist`);
    return r.data;
  });
}

async function loadSeries(rpc: EmbrRpc, series: Address | string, pre?: Series): Promise<Series> {
  if (pre) return pre;
  const [d] = await loadAccounts(rpc, [series], "series");
  return decodeSeries(d!);
}

interface MarketView {
  market: Address;
  header: MarketHeader;
  takerFeeBps: bigint;
  book: ReturnType<typeof decodeMarket>["book"];
}

async function loadMarket(rpc: EmbrRpc, series: Series, side: Side): Promise<MarketView> {
  const m = marketForSide(series, side);
  if (!m) throw new EmbrTxError("BadMarket", `the ${side} Phoenix market of this series is not set yet`);
  const [d] = await loadAccounts(rpc, [m], "phoenix market");
  const dec = decodeMarket(d!, { depth: Infinity, unixTimestamp: BigInt(Math.floor(Date.now() / 1000)) });
  return { market: m, header: dec.header, takerFeeBps: dec.market.takerFeeBps, book: dec.book };
}

/** math.checkTradeQ (nonzero, <= MAX_Q, TRADE_LOT multiple) with typed errors. */
const checkTradeQ = (q: bigint): void => typed(() => mathCheckTradeQ(q));
/** math.checkQ (nonzero, <= MAX_Q, LOT multiple) with typed errors. */
const checkLotQ = (q: bigint): void => typed(() => checkQ(q));

/** Default slippage tolerance on top of the walked worst price (1%). */
export const DEFAULT_SLIPPAGE_BPS = 100;

/** Limit price for a taker of q: walked worst price +- slippage. Throws NotEnoughLiquidity. */
export function limitFromBook(mv: Pick<MarketView, "book" | "header">, way: "buy" | "sell", q: bigint, slippageBps = DEFAULT_SLIPPAGE_BPS): bigint {
  const w = walkBook(mv.book, mv.header, way, q);
  if (!w.full || w.worstPrice === null) throw new EmbrTxError("NotEnoughLiquidity", `the book cannot fill ${q} now`);
  const bps = BigInt(slippageBps);
  return way === "buy" ? (w.worstPrice * (10_000n + bps)) / 10_000n : (w.worstPrice * (10_000n - bps) + 9_999n) / 10_000n;
}

async function mockRun(ctx: ActionContext, a: MockAction): Promise<ActionResult> {
  // The mock answers refusals with HTTP 4xx {ok:false, error}: surface them as EmbrTxError like
  // the chain path does.
  const r = await ctx.mock!.api.mock.action(a).catch((e: unknown) => {
    if (e instanceof EmbrApiError) throw new EmbrTxError(e.code, e.message, { cause: e });
    throw e;
  });
  if (!r.ok) throw new EmbrTxError(r.error, r.message ?? r.error);
  return { signature: r.signature, venue: "phoenix", created: r.created };
}

async function run(ctx: ActionContext, built: BuiltAction): Promise<ActionResult> {
  const tx = await buildAndSend(ctx, built.instructions, ctx.send);
  return { signature: tx.signature, venue: "phoenix", created: built.created, tx };
}

const str = (v: Amount) => big(v).toString();

// ---------------------------------------------------------------------------------------------
// Trades: buy / sell / lock (Phoenix Swap, plus stream_out for daily)
// ---------------------------------------------------------------------------------------------

export interface BuyParams {
  series: Address | string;
  q: Amount;
  /** Most to pay per token (micro-dollars). Default: walked worst price + slippageBps. */
  maxPrice?: Amount;
  slippageBps?: number;
  /** Open a daily Position (stream_out) after the buy, in the same transaction. */
  daily?: boolean;
  /** Who receives the daily pay (default the signer). */
  payee?: Address | string;
  /** Position nonce (default random). */
  nonce?: Amount;
  /** Pre-fetched Series account (skips one RPC call). */
  seriesAccount?: Series;
}

export async function buyInstructions(ctx: TxContext, side: Side, p: BuyParams): Promise<BuiltAction> {
  const q = big(p.q);
  checkTradeQ(q);
  const owner = ctx.signer;
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, p.series, p.seriesAccount)]);
  const mv = await loadMarket(ctx.rpc, series, side);
  const limit = p.maxPrice !== undefined ? big(p.maxPrice) : limitFromBook(mv, "buy", q, p.slippageBps);
  if (limit < TICK) throw new EmbrTxError("BadParams", "max price is below one tick ($0.01)");
  const sideMint = mintForSide(series, side);
  const ixs: Instruction[] = [
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
  ];
  const swap = buildUserBuy({ market: mv.market, header: mv.header, takerFeeBps: mv.takerFeeBps, trader: owner.address, q, p: limit });
  ixs.push(fromPhoenix(swap.instruction, owner));
  let created: Address | undefined;
  if (p.daily) {
    const payee = address(p.payee ?? owner.address);
    if (payee !== owner.address) ixs.push(createAtaIdempotentIx({ payer: owner, owner: payee, mint: cfg.usdMint }));
    const nonce = p.nonce !== undefined ? big(p.nonce) : randomNonce();
    created = positionPda(p.series, owner.address, nonce).address;
    ixs.push(
      await getStreamOutInstructionAsync({
        owner,
        rentPayer: owner,
        gpuIndex: series.gpuIndex,
        series: address(p.series),
        sideMint,
        ownerTok: ata(owner.address, sideMint),
        position: created,
        payeeUsd: ata(payee, cfg.usdMint),
        side: SIDE_U8[side],
        q,
        payee,
        nonce,
      }),
    );
  }
  return { instructions: ixs, created };
}

const buyMock = (ctx: ActionContext, type: "lockCost" | "lockIncome" | "buyLong" | "buyShort", p: BuyParams) =>
  mockRun(ctx, {
    type,
    owner: ctx.signer.address,
    series: String(p.series),
    q: str(p.q),
    ...(p.maxPrice !== undefined ? { maxPrice: str(p.maxPrice) } : {}),
    ...(p.payee ? { payee: String(p.payee) } : {}),
    ...(type === "buyLong" || type === "buyShort" ? { daily: p.daily ?? false } : {}),
  } as MockAction);

/** "Lock my cost": Phoenix IOC buy of Long + stream_out (daily) in ONE transaction. */
export async function lockCost(ctx: ActionContext, p: Omit<BuyParams, "daily">): Promise<ActionResult> {
  if (ctx.mock) return buyMock(ctx, "lockCost", p);
  return run(ctx, await buyInstructions(ctx, "long", { ...p, daily: true }));
}
export const lockCostInstructions = (ctx: TxContext, p: Omit<BuyParams, "daily">) => buyInstructions(ctx, "long", { ...p, daily: true });

/** "Lock my income": Phoenix IOC buy of Short + stream_out (daily) in ONE transaction. */
export async function lockIncome(ctx: ActionContext, p: Omit<BuyParams, "daily">): Promise<ActionResult> {
  if (ctx.mock) return buyMock(ctx, "lockIncome", p);
  return run(ctx, await buyInstructions(ctx, "short", { ...p, daily: true }));
}
export const lockIncomeInstructions = (ctx: TxContext, p: Omit<BuyParams, "daily">) => buyInstructions(ctx, "short", { ...p, daily: true });

/** Buy Long tokens on Phoenix (daily: also stream_out in the same transaction). */
export async function buyLong(ctx: ActionContext, p: BuyParams): Promise<ActionResult> {
  if (ctx.mock) return buyMock(ctx, "buyLong", p);
  return run(ctx, await buyInstructions(ctx, "long", p));
}
/** Buy Short tokens on Phoenix (daily: also stream_out in the same transaction). */
export async function buyShort(ctx: ActionContext, p: BuyParams): Promise<ActionResult> {
  if (ctx.mock) return buyMock(ctx, "buyShort", p);
  return run(ctx, await buyInstructions(ctx, "short", p));
}

export interface SellParams {
  series: Address | string;
  q: Amount;
  /** Least to receive per token (micro-dollars). Default: walked worst price - slippageBps. */
  minPrice?: Amount;
  slippageBps?: number;
  seriesAccount?: Series;
}

export async function sellInstructions(ctx: TxContext, side: Side, p: SellParams): Promise<BuiltAction> {
  const q = big(p.q);
  checkTradeQ(q);
  const owner = ctx.signer;
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, p.series, p.seriesAccount)]);
  const mv = await loadMarket(ctx.rpc, series, side);
  const limit = p.minPrice !== undefined ? big(p.minPrice) : limitFromBook(mv, "sell", q, p.slippageBps);
  const ixs: Instruction[] = [createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint })];
  const swap = buildUserSell({ market: mv.market, header: mv.header, takerFeeBps: mv.takerFeeBps, trader: owner.address, q, p: limit > 0n ? limit : 1n });
  ixs.push(fromPhoenix(swap.instruction, owner));
  return { instructions: ixs };
}

const sellMock = (ctx: ActionContext, type: "sellLong" | "sellShort", p: SellParams) =>
  mockRun(ctx, { type, owner: ctx.signer.address, series: String(p.series), q: str(p.q), ...(p.minPrice !== undefined ? { minPrice: str(p.minPrice) } : {}) });

export async function sellLong(ctx: ActionContext, p: SellParams): Promise<ActionResult> {
  if (ctx.mock) return sellMock(ctx, "sellLong", p);
  return run(ctx, await sellInstructions(ctx, "long", p));
}
export async function sellShort(ctx: ActionContext, p: SellParams): Promise<ActionResult> {
  if (ctx.mock) return sellMock(ctx, "sellShort", p);
  return run(ctx, await sellInstructions(ctx, "short", p));
}

// ---------------------------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------------------------

export interface ExitParams {
  position: Address | string;
  minPrice?: Amount;
  slippageBps?: number;
}

/**
 * Exit a daily position: unstream (hand back `paid` tUSD, get the q tokens back) then sell them
 * on Phoenix, in one transaction. The wallet needs tUSD >= paid BEFORE the transaction (the sale
 * proceeds arrive after unstream). Only whole TRADE_LOTs are sold; any sub-lot dust stays in the
 * wallet as tokens.
 */
export async function exitPositionInstructions(ctx: TxContext, p: ExitParams): Promise<BuiltAction> {
  const owner = ctx.signer;
  const [pd] = await loadAccounts(ctx.rpc, [p.position], "position");
  const pos = decodePosition(pd!);
  if (pos.owner !== owner.address) throw new EmbrTxError("NotOwner", "this position belongs to another wallet");
  if (pos.closed) throw new EmbrTxError("PositionClosed", "the position is already closed");
  const side = sideOf(pos.side);
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, pos.series)]);
  const sideMint = mintForSide(series, side);
  const ixs: Instruction[] = [
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
    await getUnstreamInstructionAsync({
      owner,
      gpuIndex: series.gpuIndex,
      series: pos.series,
      position: address(p.position),
      rentPayer: pos.rentPayer,
      sideMint,
      ownerTok: ata(owner.address, sideMint),
      ownerUsd: ata(owner.address, cfg.usdMint),
    }),
  ];
  const q = sellableQ(pos.q);
  if (q > 0n) {
    const mv = await loadMarket(ctx.rpc, series, side);
    const limit = p.minPrice !== undefined ? big(p.minPrice) : limitFromBook(mv, "sell", q, p.slippageBps);
    const swap = buildUserSell({ market: mv.market, header: mv.header, takerFeeBps: mv.takerFeeBps, trader: owner.address, q, p: limit > 0n ? limit : 1n });
    ixs.push(fromPhoenix(swap.instruction, owner));
  }
  return { instructions: ixs };
}

export async function exitPosition(ctx: ActionContext, p: ExitParams): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "exitPosition", owner: ctx.signer.address, position: String(p.position) });
  return run(ctx, await exitPositionInstructions(ctx, p));
}

export interface StreamOutParams {
  series: Address | string;
  side: Side;
  q: Amount;
  payee?: Address | string;
  nonce?: Amount;
  seriesAccount?: Series;
}

/** Turn tokens already held into a daily Position (stream_out). */
export async function streamOutInstructions(ctx: TxContext, p: StreamOutParams): Promise<BuiltAction> {
  const q = big(p.q);
  checkLotQ(q);
  const owner = ctx.signer;
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, p.series, p.seriesAccount)]);
  const sideMint = mintForSide(series, p.side);
  const payee = address(p.payee ?? owner.address);
  const nonce = p.nonce !== undefined ? big(p.nonce) : randomNonce();
  const created = positionPda(p.series, owner.address, nonce).address;
  return {
    created,
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: payee, mint: cfg.usdMint }),
      await getStreamOutInstructionAsync({
        owner,
        rentPayer: owner,
        gpuIndex: series.gpuIndex,
        series: address(p.series),
        sideMint,
        ownerTok: ata(owner.address, sideMint),
        position: created,
        payeeUsd: ata(payee, cfg.usdMint),
        side: SIDE_U8[p.side],
        q,
        payee,
        nonce,
      }),
    ],
  };
}

export async function streamOut(ctx: ActionContext, p: StreamOutParams): Promise<ActionResult> {
  if (ctx.mock)
    return mockRun(ctx, { type: "streamOut", owner: ctx.signer.address, series: String(p.series), side: p.side, q: str(p.q), ...(p.payee ? { payee: String(p.payee) } : {}), daily: true });
  return run(ctx, await streamOutInstructions(ctx, p));
}

/**
 * Collect what positions owe now (claim). One position -> claim; several -> claim_many per series
 * (payee tUSD accounts are created idempotently, paid by the signer). Anyone may call this; the
 * money always goes to each position's stored payee.
 */
export async function collectInstructions(ctx: TxContext, p: { position?: Address | string; positions?: (Address | string)[] }): Promise<BuiltAction> {
  const list = [...(p.positions ?? []), ...(p.position ? [p.position] : [])];
  if (list.length === 0) throw new EmbrTxError("BadParams", "no position given");
  const cfg = await loadConfig(ctx.rpc);
  const datas = await loadAccounts(ctx.rpc, list, "position");
  const positions = datas.map((d, i) => ({ address: address(list[i]!), ...decodePosition(d) }));
  const open = positions.filter((x) => !x.closed);
  if (open.length === 0) throw new EmbrTxError("PositionClosed", "every position given is closed");
  const bySeries = new Map<string, typeof open>();
  for (const x of open) bySeries.set(x.series, [...(bySeries.get(x.series) ?? []), x]);
  const seriesDatas = await loadAccounts(ctx.rpc, [...bySeries.keys()], "series");
  const ixs: Instruction[] = [];
  const payees = new Set<string>();
  for (const x of open) {
    if (payees.has(x.payee)) continue;
    payees.add(x.payee);
    ixs.push(createAtaIdempotentIx({ payer: ctx.signer, owner: x.payee, mint: cfg.usdMint }));
  }
  let i = 0;
  for (const [seriesAddr, group] of bySeries) {
    const series = decodeSeries(seriesDatas[i++]!);
    if (group.length === 1) {
      const x = group[0]!;
      ixs.push(await getClaimInstructionAsync({ gpuIndex: series.gpuIndex, series: address(seriesAddr), position: x.address, payeeUsd: ata(x.payee, cfg.usdMint) }));
    } else {
      const ix = await getClaimManyInstructionAsync({ gpuIndex: series.gpuIndex, series: address(seriesAddr) });
      const extra = group.flatMap((x) => [
        { address: x.address, role: AccountRole.WRITABLE },
        { address: ata(x.payee, cfg.usdMint), role: AccountRole.WRITABLE },
      ]);
      ixs.push({ ...ix, accounts: [...ix.accounts, ...extra] } as Instruction);
    }
  }
  return { instructions: ixs };
}

export async function collect(ctx: ActionContext, p: { position?: Address | string; positions?: (Address | string)[] }): Promise<ActionResult> {
  if (ctx.mock) return collectMock(ctx, p);
  return run(ctx, await collectInstructions(ctx, p));
}

/**
 * Mock collect: the mock action takes one position, so claim each in turn (same list rules as
 * collectInstructions: closed positions are skipped, all closed is PositionClosed). Returns the
 * last signature.
 */
async function collectMock(ctx: ActionContext, p: { position?: Address | string; positions?: (Address | string)[] }): Promise<ActionResult> {
  const list = [...new Set([...(p.positions ?? []), ...(p.position ? [p.position] : [])].map(String))];
  if (list.length === 0) throw new EmbrTxError("BadParams", "no position given");
  let last: ActionResult | null = null;
  for (const position of list) {
    try {
      last = await mockRun(ctx, { type: "collect", owner: ctx.signer.address, position });
    } catch (e) {
      if (e instanceof EmbrTxError && e.code === "PositionClosed") continue;
      throw e;
    }
  }
  if (!last) throw new EmbrTxError("PositionClosed", "every position given is closed");
  return last;
}

/** Change who receives a position's pay (owner only). Creates the payee's tUSD account if needed. */
export async function setPayoutInstructions(ctx: TxContext, p: { position: Address | string; payee: Address | string }): Promise<BuiltAction> {
  const cfg = await loadConfig(ctx.rpc);
  return {
    instructions: [
      createAtaIdempotentIx({ payer: ctx.signer, owner: p.payee, mint: cfg.usdMint }),
      getSetPayoutInstruction({ owner: ctx.signer, position: address(p.position), payee: address(p.payee) }),
    ],
  };
}

export async function setPayout(ctx: ActionContext, p: { position: Address | string; payee: Address | string }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "setPayout", owner: ctx.signer.address, position: String(p.position), payee: String(p.payee) });
  return run(ctx, await setPayoutInstructions(ctx, p));
}

/** Recover the rent of a closed position (the original rent payer signs). */
export async function reclaimRentInstructions(ctx: TxContext, p: { position: Address | string }): Promise<BuiltAction> {
  return { instructions: [getReclaimPositionRentInstruction({ rentPayer: ctx.signer, position: address(p.position) })] };
}

export async function reclaimRent(ctx: ActionContext, p: { position: Address | string }): Promise<ActionResult> {
  if (ctx.mock) throw new EmbrTxError("BadRequest", "reclaimRent has no mock action");
  return run(ctx, await reclaimRentInstructions(ctx, p));
}

// ---------------------------------------------------------------------------------------------
// Pair mint / redeem, settle
// ---------------------------------------------------------------------------------------------

export interface PairParams {
  series: Address | string;
  q: Amount;
  seriesAccount?: Series;
}

async function pairInstructions(ctx: TxContext, p: PairParams, kind: "mint" | "redeem"): Promise<BuiltAction> {
  const q = big(p.q);
  checkLotQ(q);
  const owner = ctx.signer;
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, p.series, p.seriesAccount)]);
  const input = {
    owner,
    series: address(p.series),
    longMint: series.longMint,
    shortMint: series.shortMint,
    ownerUsd: ata(owner.address, cfg.usdMint),
    ownerLong: ata(owner.address, series.longMint),
    ownerShort: ata(owner.address, series.shortMint),
    q,
  };
  return {
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: series.longMint }),
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: series.shortMint }),
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      kind === "mint" ? await getMintPairInstructionAsync(input) : await getRedeemPairInstructionAsync(input),
    ],
  };
}

export const mintPairInstructions = (ctx: TxContext, p: PairParams) => pairInstructions(ctx, p, "mint");
export const redeemPairInstructions = (ctx: TxContext, p: PairParams) => pairInstructions(ctx, p, "redeem");

/** Deposit ceil(q * C / U) tUSD for q Long + q Short. */
export async function mintPair(ctx: ActionContext, p: PairParams): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "mintPair", owner: ctx.signer.address, series: String(p.series), q: str(p.q) });
  return run(ctx, await mintPairInstructions(ctx, p));
}
/** Burn q Long + q Short for floor(q * C / U) tUSD. */
export async function redeemPair(ctx: ActionContext, p: PairParams): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "redeemPair", owner: ctx.signer.address, series: String(p.series), q: str(p.q) });
  return run(ctx, await redeemPairInstructions(ctx, p));
}

/** `sync` max_days that applies every ended day the ring answers (a month has at most 31). */
const SYNC_EVERY_DAY = 255;

/** Settle tokens of one side after the month is final (k == N). settle itself reads only the
 * stored k, so a sync goes first: the API can preview the month as final (every day ended and
 * answered) before the keeper's sync lands on chain. */
export async function settleTokensInstructions(ctx: TxContext, p: PairParams & { side: Side }): Promise<BuiltAction> {
  const q = big(p.q);
  checkLotQ(q);
  const owner = ctx.signer;
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, p.series, p.seriesAccount)]);
  const sideMint = mintForSide(series, p.side);
  return {
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      getSyncInstruction({ gpuIndex: series.gpuIndex, series: address(p.series), maxDays: SYNC_EVERY_DAY }),
      await getSettleInstructionAsync({
        owner,
        series: address(p.series),
        sideMint,
        ownerTok: ata(owner.address, sideMint),
        ownerUsd: ata(owner.address, cfg.usdMint),
        side: SIDE_U8[p.side],
        q,
      }),
    ],
  };
}

export async function settleTokens(ctx: ActionContext, p: PairParams & { side: Side }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "settleTokens", owner: ctx.signer.address, series: String(p.series), side: p.side, q: str(p.q) });
  return run(ctx, await settleTokensInstructions(ctx, p));
}

// ---------------------------------------------------------------------------------------------
// Intents
// ---------------------------------------------------------------------------------------------

export interface CreateIntentParams {
  series: Address | string;
  side: Side;
  q: Amount;
  triggerKind: TriggerKind;
  /** Index value that triggers (micro-dollars, on TICK). */
  triggerValue: Amount;
  /** Most to pay per token (micro-dollars, on TICK); escrow = ceil(maxPrice * q / U). */
  maxPrice: Amount;
  daily?: boolean;
  /** Unix seconds. */
  expiry: number;
  nonce?: Amount;
  positionNonce?: Amount;
  seriesAccount?: Series;
}

export async function createIntentInstructions(ctx: TxContext, p: CreateIntentParams): Promise<BuiltAction> {
  const q = big(p.q);
  checkTradeQ(q);
  const owner = ctx.signer;
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, p.series, p.seriesAccount)]);
  const sideMint = mintForSide(series, p.side);
  const nonce = p.nonce !== undefined ? big(p.nonce) : randomNonce();
  const positionNonce = p.positionNonce !== undefined ? big(p.positionNonce) : randomNonce();
  const created = intentPda(owner.address, nonce).address;
  return {
    created,
    instructions: [
      // The executor delivers tokens (or pays paid_now) to these: they must exist at execution.
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      await getCreateIntentInstructionAsync({
        owner,
        rentPayer: owner,
        gpuIndex: series.gpuIndex,
        series: address(p.series),
        intent: created,
        ownerUsd: ata(owner.address, cfg.usdMint),
        nonce,
        positionNonce,
        side: SIDE_U8[p.side],
        q,
        triggerKind: p.triggerKind === "above" ? 0 : 1,
        triggerValue: Number(big(p.triggerValue)),
        maxPrice: Number(big(p.maxPrice)),
        daily: p.daily ?? false,
        expiry: BigInt(p.expiry),
      }),
    ],
  };
}

export async function createIntent(ctx: ActionContext, p: CreateIntentParams): Promise<ActionResult> {
  if (ctx.mock)
    return mockRun(ctx, {
      type: "createIntent",
      owner: ctx.signer.address,
      series: String(p.series),
      side: p.side,
      q: str(p.q),
      triggerKind: p.triggerKind,
      triggerValue: str(p.triggerValue),
      maxPrice: str(p.maxPrice),
      daily: p.daily ?? false,
      expiry: p.expiry,
    });
  return run(ctx, await createIntentInstructions(ctx, p));
}

/** Cancel an open intent: escrow back to the owner, rent back to its payer. */
export async function cancelIntentInstructions(ctx: TxContext, p: { intent: Address | string }): Promise<BuiltAction> {
  const owner = ctx.signer;
  const [cfg, [d]] = await Promise.all([loadConfig(ctx.rpc), loadAccounts(ctx.rpc, [p.intent], "intent")]);
  const it = decodeIntent(d!);
  if (it.owner !== owner.address) throw new EmbrTxError("NotOwner", "this intent belongs to another wallet");
  return {
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      await getCancelIntentInstructionAsync({ owner, intent: address(p.intent), rentPayer: it.rentPayer, ownerUsd: ata(owner.address, cfg.usdMint) }),
    ],
  };
}

export async function cancelIntent(ctx: ActionContext, p: { intent: Address | string }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "cancelIntent", owner: ctx.signer.address, intent: String(p.intent) });
  return run(ctx, await cancelIntentInstructions(ctx, p));
}

// ---------------------------------------------------------------------------------------------
// Agent allowance
// ---------------------------------------------------------------------------------------------

export interface CreateAllowanceParams {
  agent: Address | string;
  /** Escrowed at once (micro-dollars). */
  budget: Amount;
  capPerTrade: Amount;
  tradesPerDay: number;
  /** Unix seconds. */
  endTs: number;
}

export async function createAgentAllowanceInstructions(ctx: TxContext, p: CreateAllowanceParams): Promise<BuiltAction> {
  const owner = ctx.signer;
  const cfg = await loadConfig(ctx.rpc);
  const created = allowancePda(owner.address, p.agent).address;
  return {
    created,
    instructions: [
      await getCreateAllowanceInstructionAsync({
        owner,
        rentPayer: owner,
        allowance: created,
        ownerUsd: ata(owner.address, cfg.usdMint),
        agent: address(p.agent),
        budget: big(p.budget),
        capPerTrade: big(p.capPerTrade),
        tradesPerDay: p.tradesPerDay,
        endTs: BigInt(p.endTs),
      }),
    ],
  };
}

export async function createAgentAllowance(ctx: ActionContext, p: CreateAllowanceParams): Promise<ActionResult> {
  if (ctx.mock)
    return mockRun(ctx, {
      type: "createAgentAllowance",
      owner: ctx.signer.address,
      agent: String(p.agent),
      budget: str(p.budget),
      capPerTrade: str(p.capPerTrade),
      tradesPerDay: p.tradesPerDay,
      endTs: p.endTs,
    });
  return run(ctx, await createAgentAllowanceInstructions(ctx, p));
}

export interface UpdateAllowanceParams {
  /** The allowance address, or the agent (allowance = ["agent", owner, agent]). */
  allowance?: Address | string;
  agent?: Address | string;
  capPerTrade?: Amount;
  tradesPerDay?: number;
  endTs?: number;
  /** Extra budget to escrow now (default 0). */
  addBudget?: Amount;
}

function allowanceAddr(owner: string, p: { allowance?: Address | string; agent?: Address | string }): Address {
  if (p.allowance) return address(p.allowance);
  if (p.agent) return allowancePda(owner, p.agent).address;
  throw new EmbrTxError("BadParams", "give the allowance address or the agent");
}

export async function updateAgentAllowanceInstructions(ctx: TxContext, p: UpdateAllowanceParams): Promise<BuiltAction> {
  const owner = ctx.signer;
  const addr = allowanceAddr(owner.address, p);
  const [cfg, [d]] = await Promise.all([loadConfig(ctx.rpc), loadAccounts(ctx.rpc, [addr], "allowance")]);
  const al = decodeAgentAllowance(d!);
  if (al.owner !== owner.address) throw new EmbrTxError("NotOwner", "this allowance belongs to another wallet");
  return {
    instructions: [
      await getUpdateAllowanceInstructionAsync({
        owner,
        allowance: addr,
        ownerUsd: ata(owner.address, cfg.usdMint),
        capPerTrade: p.capPerTrade !== undefined ? big(p.capPerTrade) : al.capPerTrade,
        tradesPerDay: p.tradesPerDay ?? al.tradesPerDay,
        endTs: p.endTs !== undefined ? BigInt(p.endTs) : al.endTs,
        addBudget: p.addBudget !== undefined ? big(p.addBudget) : 0n,
      }),
    ],
  };
}

export async function updateAgentAllowance(ctx: ActionContext, p: UpdateAllowanceParams): Promise<ActionResult> {
  if (ctx.mock) {
    const allowance = allowanceAddr(ctx.signer.address, p);
    // The mock's `budget` is the new TOTAL budget; on chain add_budget is a delta. Read the
    // current budget and send current + addBudget so both paths add.
    let budget: string | undefined;
    const add = p.addBudget !== undefined ? big(p.addBudget) : 0n;
    if (add !== 0n) {
      const cur = (await ctx.mock.api.agentAllowances(ctx.signer.address)).find((a) => a.address === allowance);
      if (!cur) throw new EmbrTxError("NotFound", `allowance ${allowance} not found`);
      budget = (BigInt(cur.budget) + add).toString();
    }
    return mockRun(ctx, {
      type: "updateAgentAllowance",
      owner: ctx.signer.address,
      allowance,
      ...(budget !== undefined ? { budget } : {}),
      ...(p.capPerTrade !== undefined ? { capPerTrade: str(p.capPerTrade) } : {}),
      ...(p.tradesPerDay !== undefined ? { tradesPerDay: p.tradesPerDay } : {}),
      ...(p.endTs !== undefined ? { endTs: p.endTs } : {}),
    });
  }
  return run(ctx, await updateAgentAllowanceInstructions(ctx, p));
}

/** Disconnect an agent: escrow refunded, allowance closed (effective at once). */
export async function revokeAgentAllowanceInstructions(ctx: TxContext, p: { allowance?: Address | string; agent?: Address | string }): Promise<BuiltAction> {
  const owner = ctx.signer;
  const addr = allowanceAddr(owner.address, p);
  const [cfg, [d]] = await Promise.all([loadConfig(ctx.rpc), loadAccounts(ctx.rpc, [addr], "allowance")]);
  const al = decodeAgentAllowance(d!);
  if (al.owner !== owner.address) throw new EmbrTxError("NotOwner", "this allowance belongs to another wallet");
  return {
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      await getRevokeAllowanceInstructionAsync({ owner, allowance: addr, rentPayer: al.rentPayer, ownerUsd: ata(owner.address, cfg.usdMint) }),
    ],
  };
}

export async function revokeAgentAllowance(ctx: ActionContext, p: { allowance?: Address | string; agent?: Address | string }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "revokeAgentAllowance", owner: ctx.signer.address, allowance: allowanceAddr(ctx.signer.address, p) });
  return run(ctx, await revokeAgentAllowanceInstructions(ctx, p));
}

/** Approve a pending agent trade above its caps (owner signs; Phoenix CPI inside the program). */
export async function approveAgentTradeInstructions(ctx: TxContext, p: { approval: Address | string }): Promise<BuiltAction> {
  const owner = ctx.signer;
  const [apd] = await loadAccounts(ctx.rpc, [p.approval], "approval");
  const ap = decodeApproval(apd!);
  const [cfg, [ald, sd]] = await Promise.all([loadConfig(ctx.rpc), loadAccounts(ctx.rpc, [ap.allowance, ap.series], "approval accounts")]);
  const al = decodeAgentAllowance(ald!);
  if (al.owner !== owner.address) throw new EmbrTxError("NotOwner", "this approval belongs to another wallet's agent");
  const series = decodeSeries(sd!);
  const side = sideOf(ap.side);
  const sideMint = mintForSide(series, side);
  const mv = await loadMarket(ctx.rpc, series, side);
  const created = positionPda(ap.series, owner.address, ap.nonce).address;
  return {
    created: ap.daily ? created : undefined,
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      await getApproveTradeInstructionAsync({
        owner,
        rentPayer: owner,
        allowance: ap.allowance,
        approval: address(p.approval),
        approvalRentPayer: ap.rentPayer,
        gpuIndex: series.gpuIndex,
        series: ap.series,
        sideMint,
        ownerTok: ata(owner.address, sideMint),
        ownerUsd: ata(owner.address, cfg.usdMint),
        position: created,
        phoenixProgram: cfg.phoenixProgram,
        market: mv.market,
        baseVault: address(mv.header.baseVault),
        quoteVault: address(mv.header.quoteVault),
      }),
    ],
  };
}

export async function approveAgentTrade(ctx: ActionContext, p: { approval: Address | string }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "approveAgentTrade", owner: ctx.signer.address, approval: String(p.approval) });
  return run(ctx, await approveAgentTradeInstructions(ctx, p));
}

// ---------------------------------------------------------------------------------------------
// Faucet (server-signed: the API's operator pays fee and rent)
// ---------------------------------------------------------------------------------------------

/** Ask the embr API for test dollars and a little SOL. Never throws for cooldowns: returns { error, retryAt }. */
export async function requestFaucet(p: { wallet: Address | string; baseUrl?: string; turnstileToken?: string; api?: ReturnType<typeof createApi> }): Promise<FaucetResponse> {
  const api = p.api ?? createApi({ baseUrl: p.baseUrl });
  return api.faucet({ wallet: String(p.wallet), ...(p.turnstileToken ? { turnstileToken: p.turnstileToken } : {}) });
}


// ---------------------------------------------------------------------------------------------
// Limit orders on an open book (markets held by the Phoenix Seat Manager)
// ---------------------------------------------------------------------------------------------
// A market is "open" when its authority is the Seat Manager PDA: any wallet claims its own seat
// (first order only: seat rent ~0.00066 + a refundable deposit ~0.0015, about 0.0022 SOL in all,
// measured on devnet Dec 7; GET /v1/orders `seats` says where a wallet already has one) and
// posts resting orders. A buy order locks price x q of tUSD, a sell order locks q tokens, both in
// the Phoenix market. Fills land as "free funds" in the market: withdrawFills (or cancelLimit,
// which withdraws too) moves them to the wallet. Tokens from a filled buy can then be turned into
// daily pay with streamOut. Order ids: "b-<ticks>-<seq>" / "a-<ticks>-<seq>".

export type OrderWay = "buy" | "sell";

export interface PlaceLimitParams {
  series: Address | string;
  /** Which token: the Long or the Short of the series. */
  side: Side;
  /** buy = a resting bid (locks price x q tUSD); sell = a resting ask (locks q tokens). */
  way: OrderWay;
  /** Base units, a multiple of TRADE_LOT (0.01 token). */
  q: Amount;
  /** Micro-dollars per token, a multiple of one tick ($0.01). */
  price: Amount;
  /** true (default): never takes; rejected if it would cross the book. false: takes what crosses, rests the rest. */
  postOnly?: boolean;
  seriesAccount?: Series;
}

/** "b-<ticks>-<seq>" or "a-<ticks>-<seq>", as GET /v1/orders returns it. */
export type OrderRef = string;

export function orderRef(o: { side: "bid" | "ask"; priceInTicks: bigint; orderSequenceNumber: bigint }): OrderRef {
  return `${o.side === "bid" ? "b" : "a"}-${o.priceInTicks}-${o.orderSequenceNumber}`;
}

function parseOrderRef(r: OrderRef): { side: PhxSide; priceInTicks: bigint; orderSequenceNumber: bigint } {
  const m = /^([ba])-(\d+)-(\d+)$/.exec(r);
  if (!m) throw new EmbrTxError("BadParams", `not an order id: ${r}`);
  return { side: m[1] === "b" ? PhxSide.Bid : PhxSide.Ask, priceInTicks: BigInt(m[2]!), orderSequenceNumber: BigInt(m[3]!) };
}

async function openMarket(ctx: TxContext, seriesAddr: Address | string, side: Side, pre?: Series, requireOpen = true) {
  const [cfg, series] = await Promise.all([loadConfig(ctx.rpc), loadSeries(ctx.rpc, seriesAddr, pre)]);
  const mv = await loadMarket(ctx.rpc, series, side);
  // cancel / withdraw must still work after embr took a market back from the Seat Manager
  if (requireOpen && mv.header.authority !== getSeatManagerAddress(mv.market))
    throw new EmbrTxError("BookClosed", "this market only takes instant orders (it is not open to resting orders)");
  const accts = {
    market: mv.market as string,
    trader: ctx.signer.address as string,
    baseMint: mv.header.baseMint,
    quoteMint: mv.header.quoteMint,
    baseVault: mv.header.baseVault,
    quoteVault: mv.header.quoteVault,
  };
  return { cfg, series, mv, accts, sideMint: mintForSide(series, side) };
}

/** Post a resting limit order; claims the wallet's seat on that market first if it has none. */
export async function placeLimitInstructions(ctx: TxContext, p: PlaceLimitParams): Promise<BuiltAction> {
  const q = big(p.q);
  checkTradeQ(q);
  const price = big(p.price);
  if (price < TICK || price % TICK !== 0n) throw new EmbrTxError("BadParams", "price must be a positive multiple of $0.01");
  const { cfg, mv, accts, sideMint } = await openMarket(ctx, p.series, p.side, p.seriesAccount);
  const owner = ctx.signer;
  // Phoenix rejects a crossing post-only order on chain; say so up front with the documented code
  if (p.postOnly !== false) {
    const best = p.way === "buy" ? mv.book.bestAsk : mv.book.bestBid;
    if (best !== null && (p.way === "buy" ? price >= best : price <= best))
      throw new EmbrTxError("BadParams", "a post-only order would cross the book (it would trade now)");
  }
  const ixs: Instruction[] = [
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
  ];
  const [seat] = await fetchRawMany(ctx.rpc, [getSeatAddress(mv.market, owner.address)]);
  if (!seat) ixs.push(fromPhoenix(smClaimSeat({ market: mv.market, trader: owner.address }), owner));
  // seat layout: discriminant 8, market 32, trader 32, approval_status u64 (1 = Approved)
  else if (new DataView(seat.data.buffer, seat.data.byteOffset).getBigUint64(72, true) !== 1n)
    throw new EmbrTxError("BookClosed", "this wallet's seat on the market is no longer approved");
  ixs.push(
    fromPhoenix(
      phxPlaceLimit({
        ...accts,
        side: p.way === "buy" ? PhxSide.Bid : PhxSide.Ask,
        priceInTicks: price / mv.header.tickSizeInQuoteAtomsPerBaseUnit,
        numBaseLots: q / mv.header.baseLotSize,
        kind: p.postOnly === false ? "limit" : "postOnly",
      }),
      owner,
    ),
  );
  return { instructions: ixs };
}

export async function placeLimit(ctx: ActionContext, p: PlaceLimitParams): Promise<ActionResult> {
  if (ctx.mock)
    return mockRun(ctx, { type: "placeLimit", owner: ctx.signer.address, series: String(p.series), side: p.side, way: p.way, q: str(p.q), price: str(p.price), postOnly: p.postOnly ?? true });
  return run(ctx, await placeLimitInstructions(ctx, p));
}

/** Cancel the listed orders (or every order of the wallet on that market) and withdraw everything to the wallet. */
export async function cancelLimitInstructions(ctx: TxContext, p: { series: Address | string; side: Side; orders?: OrderRef[]; seriesAccount?: Series }): Promise<BuiltAction> {
  // [] means "nothing selected", never "everything": only an absent list cancels all
  if (p.orders !== undefined && p.orders.length === 0) throw new EmbrTxError("BadParams", "no orders to cancel");
  const { cfg, accts, sideMint } = await openMarket(ctx, p.series, p.side, p.seriesAccount, false);
  const owner = ctx.signer;
  const ixs: Instruction[] = [
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
    createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
  ];
  if (p.orders) ixs.push(fromPhoenix(phxCancelByIds({ ...accts, orders: p.orders.map(parseOrderRef) }), owner));
  else ixs.push(fromPhoenix(phxCancelAll(accts), owner));
  ixs.push(fromPhoenix(phxWithdraw(accts), owner));
  return { instructions: ixs };
}

export async function cancelLimit(ctx: ActionContext, p: { series: Address | string; side: Side; orders?: OrderRef[] }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "cancelLimit", owner: ctx.signer.address, series: String(p.series), side: p.side, ...(p.orders ? { orders: p.orders } : {}) });
  return run(ctx, await cancelLimitInstructions(ctx, p));
}

/** Move filled proceeds (free funds in the market) to the wallet; resting orders stay. */
export async function withdrawFillsInstructions(ctx: TxContext, p: { series: Address | string; side: Side; seriesAccount?: Series }): Promise<BuiltAction> {
  const { cfg, accts, sideMint } = await openMarket(ctx, p.series, p.side, p.seriesAccount, false);
  const owner = ctx.signer;
  return {
    instructions: [
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: sideMint }),
      createAtaIdempotentIx({ payer: owner, owner: owner.address, mint: cfg.usdMint }),
      fromPhoenix(phxWithdraw(accts), owner),
    ],
  };
}

export async function withdrawFills(ctx: ActionContext, p: { series: Address | string; side: Side }): Promise<ActionResult> {
  if (ctx.mock) return mockRun(ctx, { type: "withdrawFills", owner: ctx.signer.address, series: String(p.series), side: p.side });
  return run(ctx, await withdrawFillsInstructions(ctx, p));
}

/** Read a wallet's resting orders straight from one market account (the API's /v1/orders does this for every market). */
export function ordersFromMarket(data: Uint8Array, owner: string, nowTs = Math.floor(Date.now() / 1000)) {
  return decodeOrders(data, { trader: owner, unixTimestamp: BigInt(nowTs) }).map((o) => ({
    id: orderRef(o),
    way: (o.side === "bid" ? "buy" : "sell") as OrderWay,
    price: o.price,
    q: o.size,
  }));
}
