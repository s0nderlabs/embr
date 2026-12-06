import { findProgramAddress, addressBytes } from "./crypto";

export const PHOENIX_PROGRAM_ID = "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY";
/** PDA of Phoenix with seeds ["log"]. */
export const PHOENIX_LOG_AUTHORITY = "7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";

/** First 8 bytes (u64 LE) of every Phoenix market account. */
export const MARKET_DISCRIMINANT = 8167313896524341111n;
/** First 8 bytes (u64 LE) of every Phoenix seat account. */
export const SEAT_DISCRIMINANT = 2002603505298356104n;
export const MARKET_HEADER_SIZE = 576;
export const SEAT_ACCOUNT_SIZE = 128;

/** embr market convention (docs/DESIGN.md section 8). */
export const EMBR_MARKET = {
  bidsSize: 512n,
  asksSize: 512n,
  numSeats: 128n,
  numQuoteLotsPerQuoteUnit: 1_000_000n, // quote lot = 1 atom of a 6-dp dollar
  numBaseLotsPerBaseUnit: 100n, // base lot = 10_000 atoms of a 6-dp token (TRADE_LOT)
  tickSizeInQuoteLotsPerBaseUnit: 10_000n, // $0.01 per token
  takerFeeBps: 0,
  /** Byte size of the market account for these sizes (header + FIFOMarket). */
  space: 84_944,
} as const;

/**
 * The open-book variant: the Phoenix Seat Manager only takes markets with
 * num_seats = bids + asks + 1 + MAX_DMMS (128), so 512/512/1153. Same trading
 * params; about 1.62 SOL of rent instead of 0.59 (refunded on tombstone).
 */
export const EMBR_OPEN_MARKET = {
  ...EMBR_MARKET,
  numSeats: 1153n,
  space: 232_544,
} as const;

/** Account roles, numerically identical to @solana/kit's AccountRole. */
export const AccountRole = {
  READONLY: 0,
  WRITABLE: 1,
  READONLY_SIGNER: 2,
  WRITABLE_SIGNER: 3,
} as const;
export type AccountRole = (typeof AccountRole)[keyof typeof AccountRole];

export interface AccountMeta {
  address: string;
  role: AccountRole;
}

/**
 * Instruction in the @solana/kit shape (programAddress, accounts with roles,
 * data). Addresses are plain base58 strings: cast to kit's branded types with
 * `ix as unknown as Instruction`, or use `toLegacyKeys` for web3.js v1.
 */
export interface PhoenixInstruction {
  programAddress: string;
  accounts: AccountMeta[];
  data: Uint8Array;
}

export function toLegacyKeys(ix: PhoenixInstruction): { pubkey: string; isSigner: boolean; isWritable: boolean }[] {
  return ix.accounts.map((a) => ({ pubkey: a.address, isSigner: a.role >= 2, isWritable: (a.role & 1) === 1 }));
}

export enum MarketStatus {
  Uninitialized = 0,
  Active = 1,
  PostOnly = 2,
  Paused = 3,
  Closed = 4,
  Tombstoned = 5,
}

export enum SeatApprovalStatus {
  NotApproved = 0,
  Approved = 1,
  Retired = 2,
}

export enum Side {
  Bid = 0,
  Ask = 1,
}

export enum SelfTradeBehavior {
  Abort = 0,
  CancelProvide = 1,
  DecrementTake = 2,
}

export enum FailedMultipleLimitOrderBehavior {
  FailOnInsufficientFundsAndAmendOnCross = 0,
  FailOnInsufficientFundsAndFailOnCross = 1,
  SkipOnInsufficientFundsAndAmendOnCross = 2,
  SkipOnInsufficientFundsAndFailOnCross = 3,
}

/** Phoenix instruction tags (first data byte). */
export const Tag = {
  Swap: 0,
  SwapWithFreeFunds: 1,
  PlaceLimitOrder: 2,
  PlaceLimitOrderWithFreeFunds: 3,
  ReduceOrder: 4,
  ReduceOrderWithFreeFunds: 5,
  CancelAllOrders: 6,
  CancelAllOrdersWithFreeFunds: 7,
  CancelUpTo: 8,
  CancelUpToWithFreeFunds: 9,
  CancelMultipleOrdersById: 10,
  CancelMultipleOrdersByIdWithFreeFunds: 11,
  WithdrawFunds: 12,
  DepositFunds: 13,
  RequestSeat: 14,
  Log: 15,
  PlaceMultiplePostOnlyOrders: 16,
  PlaceMultiplePostOnlyOrdersWithFreeFunds: 17,
  InitializeMarket: 100,
  ClaimAuthority: 101,
  NameSuccessor: 102,
  ChangeMarketStatus: 103,
  ChangeSeatStatus: 104,
  RequestSeatAuthorized: 105,
  EvictSeat: 106,
  ForceCancelOrders: 107,
  CollectFees: 108,
  ChangeFeeRecipient: 109,
} as const;

// ---------------------------------------------------------------- PDAs

/** Phoenix vault: seeds ["vault", market, mint]. */
export function getVaultAddress(market: string, mint: string): string {
  return findProgramAddress(["vault", addressBytes(market), addressBytes(mint)], PHOENIX_PROGRAM_ID)[0];
}

/** Phoenix seat: seeds ["seat", market, trader]. */
export function getSeatAddress(market: string, trader: string): string {
  return findProgramAddress(["seat", addressBytes(market), addressBytes(trader)], PHOENIX_PROGRAM_ID)[0];
}

/** Phoenix log authority: seeds ["log"] (constant, exported for checks). */
export function getLogAuthority(): string {
  return findProgramAddress(["log"], PHOENIX_PROGRAM_ID)[0];
}

/** Associated token account (classic SPL Token), owner may be off curve. */
export function getAssociatedTokenAddress(owner: string, mint: string): string {
  return findProgramAddress(
    [addressBytes(owner), addressBytes(TOKEN_PROGRAM_ID), addressBytes(mint)],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}
