// Hand-written Phoenix Legacy instruction encoders (borsh, little endian).
// Account lists and byte layouts: docs/PHOENIX.md. Checked byte for byte
// against the phoenix-v1 0.2.4 builders (test/fixtures/oracle.json).
import { addressBytes, findProgramAddress } from "./crypto";
import {
  AccountRole,
  EMBR_MARKET,
  FailedMultipleLimitOrderBehavior,
  MarketStatus,
  PHOENIX_LOG_AUTHORITY,
  PHOENIX_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  SeatApprovalStatus,
  SelfTradeBehavior,
  Side,
  TOKEN_PROGRAM_ID,
  Tag,
  getAssociatedTokenAddress,
  getSeatAddress,
  getVaultAddress,
  type AccountMeta,
  type PhoenixInstruction,
} from "./constants";

class W {
  private parts: number[] = [];
  u8(v: number) {
    this.parts.push(v & 0xff);
    return this;
  }
  bool(v: boolean) {
    return this.u8(v ? 1 : 0);
  }
  u16(v: number) {
    return this.uN(v, 2);
  }
  u32(v: number) {
    return this.uN(v, 4);
  }
  uN(v: bigint | number, bytes: number) {
    let x = BigInt(v);
    if (x < 0n || x >= 1n << BigInt(8 * bytes)) throw new Error(`value ${x} does not fit in u${bytes * 8}`);
    for (let i = 0; i < bytes; i++) {
      this.parts.push(Number(x & 0xffn));
      x >>= 8n;
    }
    return this;
  }
  u64(v: bigint | number) {
    return this.uN(v, 8);
  }
  u128(v: bigint | number) {
    return this.uN(v, 16);
  }
  optU64(v: bigint | number | null | undefined) {
    return v === null || v === undefined ? this.u8(0) : this.u8(1).u64(v);
  }
  optU32(v: number | null | undefined) {
    return v === null || v === undefined ? this.u8(0) : this.u8(1).u32(v);
  }
  optU128(v: bigint | number | null | undefined) {
    return v === null || v === undefined ? this.u8(0) : this.u8(1).u128(v);
  }
  pubkey(a: string) {
    for (const b of addressBytes(a)) this.parts.push(b);
    return this;
  }
  bytes() {
    return Uint8Array.from(this.parts);
  }
}

const ro = (address: string): AccountMeta => ({ address, role: AccountRole.READONLY });
const rw = (address: string): AccountMeta => ({ address, role: AccountRole.WRITABLE });
const roS = (address: string): AccountMeta => ({ address, role: AccountRole.READONLY_SIGNER });
const rwS = (address: string): AccountMeta => ({ address, role: AccountRole.WRITABLE_SIGNER });
const head = (market: string): AccountMeta[] => [ro(PHOENIX_PROGRAM_ID), ro(PHOENIX_LOG_AUTHORITY), rw(market)];
const ix = (accounts: AccountMeta[], data: Uint8Array): PhoenixInstruction => ({
  programAddress: PHOENIX_PROGRAM_ID,
  accounts,
  data,
});

/** Market + mints, plus optional explicit trader token accounts (default: the trader's ATAs). */
export interface TraderAccounts {
  market: string;
  trader: string;
  baseMint: string;
  quoteMint: string;
  baseAccount?: string;
  quoteAccount?: string;
  /** Pass the vaults (e.g. from the decoded header) to skip PDA derivation. */
  baseVault?: string;
  quoteVault?: string;
}

function traderVaultAccounts(a: TraderAccounts): AccountMeta[] {
  return [
    rw(a.baseAccount ?? getAssociatedTokenAddress(a.trader, a.baseMint)),
    rw(a.quoteAccount ?? getAssociatedTokenAddress(a.trader, a.quoteMint)),
    rw(a.baseVault ?? getVaultAddress(a.market, a.baseMint)),
    rw(a.quoteVault ?? getVaultAddress(a.market, a.quoteMint)),
    ro(TOKEN_PROGRAM_ID),
  ];
}

// ---------------------------------------------------------------- admin

export interface InitializeMarketArgs {
  market: string;
  marketCreator: string;
  baseMint: string;
  quoteMint: string;
  bidsSize?: bigint;
  asksSize?: bigint;
  numSeats?: bigint;
  numQuoteLotsPerQuoteUnit?: bigint;
  tickSizeInQuoteLotsPerBaseUnit?: bigint;
  numBaseLotsPerBaseUnit?: bigint;
  takerFeeBps?: number;
  feeCollector?: string;
  rawBaseUnitsPerBaseUnit?: number | null;
}

/**
 * InitializeMarket (100). The market account must already exist: create it in
 * the same transaction with SystemProgram.createAccount (owner = Phoenix,
 * space = EMBR_MARKET.space for 512/512/128, rent from getMinimumBalanceForRentExemption).
 * Defaults are the embr convention; fee collector defaults to the creator.
 */
export function initializeMarket(a: InitializeMarketArgs): PhoenixInstruction {
  const data = new W()
    .u8(Tag.InitializeMarket)
    .u64(a.bidsSize ?? EMBR_MARKET.bidsSize)
    .u64(a.asksSize ?? EMBR_MARKET.asksSize)
    .u64(a.numSeats ?? EMBR_MARKET.numSeats)
    .u64(a.numQuoteLotsPerQuoteUnit ?? EMBR_MARKET.numQuoteLotsPerQuoteUnit)
    .u64(a.tickSizeInQuoteLotsPerBaseUnit ?? EMBR_MARKET.tickSizeInQuoteLotsPerBaseUnit)
    .u64(a.numBaseLotsPerBaseUnit ?? EMBR_MARKET.numBaseLotsPerBaseUnit)
    .u16(a.takerFeeBps ?? EMBR_MARKET.takerFeeBps)
    .pubkey(a.feeCollector ?? a.marketCreator)
    .optU32(a.rawBaseUnitsPerBaseUnit ?? null)
    .bytes();
  return ix(
    [
      ...head(a.market),
      rwS(a.marketCreator),
      ro(a.baseMint),
      ro(a.quoteMint),
      rw(getVaultAddress(a.market, a.baseMint)),
      rw(getVaultAddress(a.market, a.quoteMint)),
      ro(SYSTEM_PROGRAM_ID),
      ro(TOKEN_PROGRAM_ID),
    ],
    data,
  );
}

/**
 * ChangeMarketStatus (103). Valid moves include PostOnly <-> Active,
 * Active -> Paused, Paused/PostOnly -> Closed, Closed -> Tombstoned (NOT Active -> Closed).
 * On Tombstoned the market lamports go to `receiver` (optional 5th account) or the authority.
 */
export function changeMarketStatus(a: {
  authority: string;
  market: string;
  status: MarketStatus;
  receiver?: string;
}): PhoenixInstruction {
  const accounts = [...head(a.market), rwS(a.authority)];
  if (a.receiver) accounts.push(rw(a.receiver));
  return ix(accounts, new W().u8(Tag.ChangeMarketStatus).u8(a.status).bytes());
}

/** RequestSeatAuthorized (105): authority creates the seat PDA for `trader`, `payer` pays its rent. */
export function requestSeatAuthorized(a: {
  authority: string;
  payer: string;
  market: string;
  trader: string;
}): PhoenixInstruction {
  return ix(
    [
      ...head(a.market),
      roS(a.authority),
      rwS(a.payer),
      ro(a.trader),
      rw(getSeatAddress(a.market, a.trader)),
      ro(SYSTEM_PROGRAM_ID),
    ],
    Uint8Array.of(Tag.RequestSeatAuthorized),
  );
}

/** ChangeSeatStatus (104). NotApproved -> Approved registers the trader on the market. */
export function changeSeatStatus(a: {
  authority: string;
  market: string;
  trader: string;
  status: SeatApprovalStatus;
}): PhoenixInstruction {
  return ix(
    [...head(a.market), roS(a.authority), rw(getSeatAddress(a.market, a.trader))],
    Uint8Array.of(Tag.ChangeSeatStatus, a.status),
  );
}

/**
 * EvictSeat (106): authority withdraws a trader's free funds to the trader's
 * token accounts and removes the trader from the market. The seat must be
 * NotApproved or Retired and the trader must have no resting orders.
 */
export function evictSeat(a: Omit<TraderAccounts, "trader"> & { authority: string; trader: string }): PhoenixInstruction {
  return ix(
    [
      ...head(a.market),
      roS(a.authority),
      ro(a.trader),
      ro(getSeatAddress(a.market, a.trader)),
      ...traderVaultAccounts(a),
    ],
    Uint8Array.of(Tag.EvictSeat),
  );
}

// ---------------------------------------------------------------- trading

export interface LimitOrderArgs extends TraderAccounts {
  side: Side;
  priceInTicks: bigint;
  numBaseLots: bigint;
  /** "postOnly" (never crosses) or "limit" (may cross, rests the remainder). Default postOnly. */
  kind?: "postOnly" | "limit";
  clientOrderId?: bigint;
  /** postOnly: reject if it would cross (default true) or amend to the best non-crossing price. */
  rejectPostOnly?: boolean;
  /** limit: default CancelProvide (matches the phoenix-v1 default). */
  selfTradeBehavior?: SelfTradeBehavior;
  matchLimit?: bigint | null;
  useOnlyDepositedFunds?: boolean;
  lastValidSlot?: bigint | null;
  lastValidUnixTimestampInSeconds?: bigint | null;
  failSilentlyOnInsufficientFunds?: boolean;
}

/** PlaceLimitOrder (2): needs an approved seat. */
export function placeLimitOrder(a: LimitOrderArgs): PhoenixInstruction {
  const w = new W().u8(Tag.PlaceLimitOrder);
  if ((a.kind ?? "postOnly") === "postOnly") {
    w.u8(0)
      .u8(a.side)
      .u64(a.priceInTicks)
      .u64(a.numBaseLots)
      .u128(a.clientOrderId ?? 0n)
      .bool(a.rejectPostOnly ?? true)
      .bool(a.useOnlyDepositedFunds ?? false)
      .optU64(a.lastValidSlot)
      .optU64(a.lastValidUnixTimestampInSeconds)
      .bool(a.failSilentlyOnInsufficientFunds ?? false);
  } else {
    w.u8(1)
      .u8(a.side)
      .u64(a.priceInTicks)
      .u64(a.numBaseLots)
      .u8(a.selfTradeBehavior ?? SelfTradeBehavior.CancelProvide)
      .optU64(a.matchLimit)
      .u128(a.clientOrderId ?? 0n)
      .bool(a.useOnlyDepositedFunds ?? false)
      .optU64(a.lastValidSlot)
      .optU64(a.lastValidUnixTimestampInSeconds)
      .bool(a.failSilentlyOnInsufficientFunds ?? false);
  }
  return ix(
    [...head(a.market), roS(a.trader), ro(getSeatAddress(a.market, a.trader)), ...traderVaultAccounts(a)],
    w.bytes(),
  );
}

export interface CondensedOrder {
  priceInTicks: bigint;
  sizeInBaseLots: bigint;
  lastValidSlot?: bigint | null;
  lastValidUnixTimestampInSeconds?: bigint | null;
}

/** PlaceMultiplePostOnlyOrders (16): the maker's quote refresh. Needs an approved seat. */
export function placeMultiplePostOnlyOrders(
  a: TraderAccounts & {
    bids: CondensedOrder[];
    asks: CondensedOrder[];
    clientOrderId?: bigint | null;
    failedBehavior?: FailedMultipleLimitOrderBehavior;
  },
): PhoenixInstruction {
  const w = new W().u8(Tag.PlaceMultiplePostOnlyOrders);
  for (const list of [a.bids, a.asks]) {
    w.u32(list.length);
    for (const o of list) {
      w.u64(o.priceInTicks).u64(o.sizeInBaseLots).optU64(o.lastValidSlot).optU64(o.lastValidUnixTimestampInSeconds);
    }
  }
  w.optU128(a.clientOrderId ?? null).u8(
    a.failedBehavior ?? FailedMultipleLimitOrderBehavior.FailOnInsufficientFundsAndFailOnCross,
  );
  return ix(
    [...head(a.market), roS(a.trader), ro(getSeatAddress(a.market, a.trader)), ...traderVaultAccounts(a)],
    w.bytes(),
  );
}

/** CancelAllOrders (6): cancels every resting order of the trader and withdraws to its token accounts. */
export function cancelAllOrders(a: TraderAccounts): PhoenixInstruction {
  return ix([...head(a.market), roS(a.trader), ...traderVaultAccounts(a)], Uint8Array.of(Tag.CancelAllOrders));
}

/** WithdrawFunds (12): withdraw free funds; null amounts = everything. */
export function withdrawFunds(
  a: TraderAccounts & { quoteLotsToWithdraw?: bigint | null; baseLotsToWithdraw?: bigint | null },
): PhoenixInstruction {
  const data = new W()
    .u8(Tag.WithdrawFunds)
    .optU64(a.quoteLotsToWithdraw)
    .optU64(a.baseLotsToWithdraw)
    .bytes();
  return ix([...head(a.market), roS(a.trader), ...traderVaultAccounts(a)], data);
}

export interface IocArgs {
  side: Side;
  /** Worst acceptable price in ticks; null = market order (embr never uses null). */
  priceInTicks: bigint | null;
  numBaseLots: bigint;
  numQuoteLots?: bigint;
  /** Default = numBaseLots, i.e. full fill or the whole transaction fails. */
  minBaseLotsToFill?: bigint;
  minQuoteLotsToFill?: bigint;
  selfTradeBehavior?: SelfTradeBehavior;
  matchLimit?: bigint | null;
  clientOrderId?: bigint;
  lastValidSlot?: bigint | null;
  lastValidUnixTimestampInSeconds?: bigint | null;
}

/** Borsh bytes of OrderPacket::ImmediateOrCancel (64 bytes with a price and no options). */
export function encodeIocPacket(o: IocArgs): Uint8Array {
  return new W()
    .u8(2)
    .u8(o.side)
    .optU64(o.priceInTicks)
    .u64(o.numBaseLots)
    .u64(o.numQuoteLots ?? 0n)
    .u64(o.minBaseLotsToFill ?? o.numBaseLots)
    .u64(o.minQuoteLotsToFill ?? 0n)
    .u8(o.selfTradeBehavior ?? SelfTradeBehavior.Abort)
    .optU64(o.matchLimit)
    .u128(o.clientOrderId ?? 0n)
    .bool(false) // use_only_deposited_funds: Swap (0) requires false
    .optU64(o.lastValidSlot)
    .optU64(o.lastValidUnixTimestampInSeconds)
    .bytes();
}

/** Swap (0): IOC against the book from the trader's wallet token accounts. No seat needed. */
export function swap(a: TraderAccounts & IocArgs): PhoenixInstruction {
  const packet = encodeIocPacket(a);
  const data = new Uint8Array(1 + packet.length);
  data[0] = Tag.Swap;
  data.set(packet, 1);
  return ix([...head(a.market), roS(a.trader), ...traderVaultAccounts(a)], data);
}

// ---------------------------------------------------------------- authority hand-over + user orders

/** NameSuccessor (102): the market authority names who may claim authority next. */
export function nameSuccessor(a: { market: string; authority: string; successor: string }): PhoenixInstruction {
  return ix([...head(a.market), roS(a.authority)], new W().u8(Tag.NameSuccessor).pubkey(a.successor).bytes());
}

/** ClaimAuthority (101): the named successor takes the market authority. */
export function claimAuthority(a: { market: string; successor: string }): PhoenixInstruction {
  return ix([...head(a.market), roS(a.successor)], Uint8Array.of(Tag.ClaimAuthority));
}

/**
 * ForceCancelOrders (107): the market authority cancels a trader's resting orders on one side
 * (the seat must no longer be Approved) and returns the funds to the trader's token accounts.
 */
export function forceCancelOrders(a: TraderAccounts & { authority: string; side: Side }): PhoenixInstruction {
  // CancelUpToParams { side, tick_limit: None, num_orders_to_search: None, num_orders_to_cancel: None }
  const data = new W().u8(Tag.ForceCancelOrders).u8(a.side).optU64(null).optU32(null).optU32(null).bytes();
  return ix(
    [...head(a.market), roS(a.authority), ro(a.trader), ro(getSeatAddress(a.market, a.trader)), ...traderVaultAccounts(a)],
    data,
  );
}

export interface OrderId {
  side: Side;
  priceInTicks: bigint;
  orderSequenceNumber: bigint;
}

/** CancelMultipleOrdersById (10): cancel the listed orders and withdraw their funds to the trader's token accounts. */
export function cancelMultipleOrdersById(a: TraderAccounts & { orders: OrderId[] }): PhoenixInstruction {
  const w = new W().u8(Tag.CancelMultipleOrdersById).u32(a.orders.length);
  for (const o of a.orders) w.u8(o.side).u64(o.priceInTicks).u64(o.orderSequenceNumber);
  return ix([...head(a.market), roS(a.trader), ...traderVaultAccounts(a)], w.bytes());
}

// ---------------------------------------------------------------- Phoenix Seat Manager (PSMx...)
// Ellipsis Labs' permissionless seat program (github.com/Ellipsis-Labs/phoenix-seat-manager-v1).
// Once it holds a market's authority, any trader can ClaimSeat with its own signature; whoever ran
// ClaimMarketAuthority stays the Seat Manager authority (market status, DMMs, naming a successor).

export const SEAT_MANAGER_PROGRAM_ID = "PSMxQbAoDWDbvd9ezQJgARyq6R9L5kJAasaLDVcZwf1";

export const SmTag = {
  ClaimMarketAuthority: 0,
  ClaimSeat: 1,
  ClaimSeatAuthorized: 2,
  EvictSeat: 3,
  AddDesignatedMarketMaker: 4,
  RemoveDesignatedMarketMaker: 5,
  ChangeMarketStatus: 8,
  NameMarketAuthoritySuccessor: 9,
} as const;

const smIx = (accounts: AccountMeta[], data: Uint8Array): PhoenixInstruction => ({
  programAddress: SEAT_MANAGER_PROGRAM_ID,
  accounts,
  data,
});

/** Seat Manager state PDA for a market: seeds [market]. */
export function getSeatManagerAddress(market: string): string {
  return findProgramAddress([addressBytes(market)], SEAT_MANAGER_PROGRAM_ID)[0];
}

/** Seat deposit collector PDA: seeds [market, "deposit"]. */
export function getSeatDepositCollectorAddress(market: string): string {
  return findProgramAddress([addressBytes(market), "deposit"], SEAT_MANAGER_PROGRAM_ID)[0];
}

/**
 * ClaimMarketAuthority (0): the Seat Manager PDA takes the market authority (Phoenix must already
 * name it successor). `payer` becomes the Seat Manager authority. The deposit collector must hold
 * 2 token-account rents per existing seat first.
 */
export function smClaimMarketAuthority(a: { market: string; payer: string }): PhoenixInstruction {
  return smIx(
    [
      ro(PHOENIX_PROGRAM_ID),
      ro(PHOENIX_LOG_AUTHORITY),
      rw(a.market),
      rw(getSeatManagerAddress(a.market)),
      rwS(a.payer),
      ro(getSeatDepositCollectorAddress(a.market)),
      ro(SYSTEM_PROGRAM_ID),
    ],
    Uint8Array.of(SmTag.ClaimMarketAuthority),
  );
}

/**
 * ClaimSeat (1): permissionless. The trader signs and gets an approved seat; `payer` (usually the
 * trader) pays the seat rent and a deposit of 2 token-account rents (refunded on eviction).
 */
export function smClaimSeat(a: { market: string; trader: string; payer?: string }): PhoenixInstruction {
  const payer = a.payer ?? a.trader;
  const accounts = [
    ro(PHOENIX_PROGRAM_ID),
    ro(PHOENIX_LOG_AUTHORITY),
    rw(a.market),
    rw(getSeatManagerAddress(a.market)),
    rw(getSeatDepositCollectorAddress(a.market)),
    payer === a.trader ? rwS(a.trader) : roS(a.trader),
    rwS(payer),
    rw(getSeatAddress(a.market, a.trader)),
    ro(SYSTEM_PROGRAM_ID),
  ];
  return smIx(accounts, Uint8Array.of(SmTag.ClaimSeat));
}

/** AddDesignatedMarketMaker (4): a DMM's seat can never be evicted by the Seat Manager. */
export function smAddDesignatedMarketMaker(a: { market: string; trader: string; authority: string }): PhoenixInstruction {
  return smIx([ro(a.market), rw(getSeatManagerAddress(a.market)), ro(a.trader), roS(a.authority)], Uint8Array.of(SmTag.AddDesignatedMarketMaker));
}

/** NameMarketAuthoritySuccessor (9): the Seat Manager authority names who may reclaim the market. */
export function smNameMarketAuthoritySuccessor(a: { market: string; authority: string; successor: string }): PhoenixInstruction {
  return smIx(
    [ro(PHOENIX_PROGRAM_ID), ro(PHOENIX_LOG_AUTHORITY), rw(a.market), ro(getSeatManagerAddress(a.market)), roS(a.authority)],
    new W().u8(SmTag.NameMarketAuthoritySuccessor).pubkey(a.successor).bytes(),
  );
}
