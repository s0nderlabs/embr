// Phoenix market lifecycle for embr: create (seeded address, idempotent), activate, approve the
// maker seat, and the full tombstone (docs/PHOENIX.md section 8). Built only with @embr/phoenix.
import * as phx from "@embr/phoenix";
import type { KeyPairSigner } from "@solana/kit";
import { getAccount, getAccounts, rentExempt, sendTx } from "./chain";
import { kitIx } from "./embr";
import { ata, createAccountWithSeed, createAtaIdempotent, seededAddress, transferSol } from "./spl";

export const SEAT_STATUS_OFFSET = 72; // discriminant 8, market 32, trader 32, approval_status u64

/** Deterministic market address: createAccountWithSeed(base = authority, seed, owner = Phoenix). */
export const marketSeed = (gpu: string, month: number, side: "L" | "S") => `embr-mkt-${gpu}-${month}-${side}`;

export async function marketAddress(authority: string, seed: string): Promise<string> {
  return seededAddress(authority, seed, phx.PHOENIX_PROGRAM_ID);
}

export interface EnsureMarketResult {
  market: string;
  sigs: Record<string, string>;
}

/**
 * Creates (if missing) and activates a 512/512/128 embr market for base/quote, with `authority` as
 * market authority and fee collector, then requests and approves a seat for `maker`. Safe to re-run.
 */
export async function ensureMarket(a: {
  authority: KeyPairSigner;
  maker: string;
  baseMint: string;
  quoteMint: string;
  seed: string;
  label: string;
  /** Hand the market to the Phoenix Seat Manager so anyone can post orders (default true). */
  openBook?: boolean;
}): Promise<EnsureMarketResult> {
  const auth = a.authority.address;
  const market = await marketAddress(auth, a.seed);
  const sigs: Record<string, string> = {};
  let acct = await getAccount(market);
  const size = a.openBook !== false ? phx.EMBR_OPEN_MARKET : phx.EMBR_MARKET;
  if (!acct) {
    const lamports = await rentExempt(size.space);
    sigs.init = await sendTx(`${a.label} create+init market`, a.authority, [
      createAccountWithSeed({
        payer: auth,
        newAccount: market,
        base: auth,
        seed: a.seed,
        lamports,
        space: size.space,
        owner: phx.PHOENIX_PROGRAM_ID,
      }),
      kitIx(phx.initializeMarket({ market, marketCreator: auth, baseMint: a.baseMint, quoteMint: a.quoteMint, numSeats: size.numSeats })),
    ], { cuLimit: 400_000 });
    acct = await getAccount(market);
  }
  if (!acct) throw new Error(`${a.label}: market ${market} missing after init`);
  const header = phx.decodeMarketHeader(acct.data);
  if (header.baseMint !== a.baseMint || header.quoteMint !== a.quoteMint) {
    throw new Error(`${a.label}: market ${market} has other mints`);
  }
  const sm = phx.getSeatManagerAddress(market);
  if (header.authority === sm) {
    // already open: the maker's seat was approved before the hand-over and it is a DMM
    return { market, sigs };
  }
  const ixs = [];
  if (header.status === phx.MarketStatus.PostOnly) {
    ixs.push(kitIx(phx.changeMarketStatus({ authority: auth, market, status: phx.MarketStatus.Active })));
  }
  const seat = phx.getSeatAddress(market, a.maker);
  const seatAcct = await getAccount(seat);
  if (!seatAcct) {
    ixs.push(kitIx(phx.requestSeatAuthorized({ authority: auth, payer: auth, market, trader: a.maker })));
  }
  const seatStatus = seatAcct ? Number(new DataView(seatAcct.data.buffer, seatAcct.data.byteOffset).getBigUint64(SEAT_STATUS_OFFSET, true)) : 0;
  if (seatStatus !== phx.SeatApprovalStatus.Approved) {
    ixs.push(kitIx(phx.changeSeatStatus({ authority: auth, market, trader: a.maker, status: phx.SeatApprovalStatus.Approved })));
  }
  if (ixs.length) sigs.activate = await sendTx(`${a.label} activate + seat`, a.authority, ixs);
  // only an open-sized market (512/512/1153) can go to the Seat Manager; older 128-seat markets stay as they are
  if (a.openBook !== false && header.numSeats === Number(phx.EMBR_OPEN_MARKET.numSeats))
    Object.assign(sigs, await openToSeatManager({ authority: a.authority, market, makers: [a.maker], label: a.label }));
  return { market, sigs };
}

/** Lamports the Seat Manager wants in a market's deposit collector before it takes the market:
 *  2 token-account rents per registered trader, and never below the rent-exempt minimum of an
 *  empty account (the collector is a plain system account). */
async function depositNeeded(registered: number): Promise<bigint> {
  const tokenRent = await rentExempt(165);
  return [BigInt(registered) * 2n * tokenRent, await rentExempt(0)].reduce((a, b) => (a > b ? a : b));
}

/**
 * Open a market's order book to everyone: hand its authority to the Phoenix Seat Manager
 * (PSMx...), so any wallet can ClaimSeat with its own signature and post limit orders. Our
 * `authority` stays the Seat Manager authority (status, successor, DMMs), and each maker is made a
 * DMM so its seat can never be evicted. Idempotent.
 */
export async function openToSeatManager(a: {
  authority: KeyPairSigner;
  market: string;
  makers: string[];
  label: string;
}): Promise<Record<string, string>> {
  const auth = a.authority.address;
  const sigs: Record<string, string> = {};
  const acct = await getAccount(a.market);
  if (!acct) throw new Error(`${a.label}: market ${a.market} missing`);
  const m = phx.decodeMarket(acct.data, { depth: 0 });
  const sm = phx.getSeatManagerAddress(a.market);
  if (m.header.authority === sm) return sigs;
  if (m.header.authority !== auth) throw new Error(`${a.label}: market authority is ${m.header.authority}, not ours`);
  const collector = phx.getSeatDepositCollectorAddress(a.market);
  const have = (await getAccount(collector))?.lamports ?? 0n;
  const need = await depositNeeded(m.traders.length);
  const ixs = [];
  if (have < need) ixs.push(transferSol({ from: auth, to: collector, lamports: need - have }));
  ixs.push(
    kitIx(phx.nameSuccessor({ market: a.market, authority: auth, successor: sm })),
    kitIx(phx.smClaimMarketAuthority({ market: a.market, payer: auth })),
    ...a.makers.map((t) => kitIx(phx.smAddDesignatedMarketMaker({ market: a.market, trader: t, authority: auth }))),
  );
  sigs.open_book = await sendTx(`${a.label} open book (Seat Manager)`, a.authority, ixs);
  return sigs;
}

/** Take a market back from the Seat Manager (we are its authority): name us successor, claim. */
async function reclaimFromSeatManager(authority: KeyPairSigner, market: string, label: string): Promise<string> {
  const auth = authority.address;
  return sendTx(`${label} reclaim authority from Seat Manager`, authority, [
    kitIx(phx.smNameMarketAuthoritySuccessor({ market, authority: auth, successor: auth })),
    kitIx(phx.claimAuthority({ market, successor: auth })),
  ]);
}

/** Status of a market account, or null when it is gone (tombstoned accounts are emptied). */
export async function marketStatus(market: string): Promise<number | null> {
  const acct = await getAccount(market);
  if (!acct || acct.data.length < phx.MARKET_HEADER_SIZE) return null;
  return phx.decodeMarketHeader(acct.data).status;
}

/**
 * Full tombstone. A market held by the Seat Manager is reclaimed first. `makers` = signers we hold
 * for registered traders (they cancel + withdraw themselves); every other registered trader is
 * retired, force-cancelled if it still has resting orders, and evicted by the authority (its funds
 * go to its ATAs, created if missing). Seat Manager deposits stay in its collector PDA. Returns the signatures
 * and the lamports the authority got back.
 */
export async function tombstoneMarket(a: {
  authority: KeyPairSigner;
  market: string;
  makers: KeyPairSigner[];
  label: string;
}): Promise<{ sigs: Record<string, string>; recovered: bigint }> {
  const auth = a.authority.address;
  const sigs: Record<string, string> = {};
  const acct = await getAccount(a.market);
  if (!acct || acct.data.length < phx.MARKET_HEADER_SIZE) return { sigs, recovered: 0n };
  const start = (await getAccount(auth))?.lamports ?? 0n;
  const m = phx.decodeMarket(acct.data, { depth: Infinity });
  const h = m.header;
  if (h.status === phx.MarketStatus.Tombstoned) return { sigs, recovered: 0n };
  const wasOpen = h.authority === phx.getSeatManagerAddress(a.market);
  if (wasOpen) sigs.reclaim = await reclaimFromSeatManager(a.authority, a.market, a.label);
  // Evicting through Phoenix (needed for force-cancel) skips the Seat Manager's deposit refund, and
  // its collector PDA can no longer pay out once the market is ours: embr refunds each user seat's
  // deposit (2 token-account rents) itself, so "refundable" stays true.
  const deposit = wasOpen ? 2n * (await rentExempt(165)) : 0n;
  const base = { market: a.market, baseMint: h.baseMint, quoteMint: h.quoteMint, baseVault: h.baseVault, quoteVault: h.quoteVault };

  // 1. makers we hold: cancel all + withdraw all
  for (const t of m.traders) {
    const mk = a.makers.find((s) => s.address === t.trader);
    if (!mk) continue;
    if (t.baseLotsLocked + t.quoteLotsLocked + t.baseLotsFree + t.quoteLotsFree === 0n) continue;
    sigs[`cancel_withdraw_${t.trader.slice(0, 6)}`] = await sendTx(`${a.label} cancel + withdraw (${t.trader.slice(0, 6)})`, mk, [
      createAtaIdempotent({ payer: mk.address, owner: mk.address, mint: h.baseMint }),
      createAtaIdempotent({ payer: mk.address, owner: mk.address, mint: h.quoteMint }),
      kitIx(phx.cancelAllOrders({ ...base, trader: mk.address })),
      kitIx(phx.withdrawFunds({ ...base, trader: mk.address })),
    ]);
  }

  // 2. authority: retire + evict every registered trader (ATAs created for traders we do not hold)
  const refreshed = phx.decodeMarket((await getAccount(a.market))!.data, { depth: Infinity });
  for (const t of refreshed.traders) {
    const resting = t.baseLotsLocked > 0n || t.quoteLotsLocked > 0n;
    const seat = phx.getSeatAddress(a.market, t.trader);
    const [seatAcct, baseAta, quoteAta] = await getAccounts([seat, ata(t.trader, h.baseMint), ata(t.trader, h.quoteMint)]);
    const ixs = [];
    if (!baseAta) ixs.push(createAtaIdempotent({ payer: auth, owner: t.trader, mint: h.baseMint }));
    if (!quoteAta) ixs.push(createAtaIdempotent({ payer: auth, owner: t.trader, mint: h.quoteMint }));
    const st = seatAcct ? Number(new DataView(seatAcct.data.buffer, seatAcct.data.byteOffset).getBigUint64(SEAT_STATUS_OFFSET, true)) : -1;
    if (st === phx.SeatApprovalStatus.Approved) {
      ixs.push(kitIx(phx.changeSeatStatus({ authority: auth, market: a.market, trader: t.trader, status: phx.SeatApprovalStatus.Retired })));
    }
    // a user's resting orders (open book): ForceCancelOrders needs the seat no longer Approved,
    // and returns the funds to the trader's token accounts before the eviction
    if (resting) for (const side of [phx.Side.Bid, phx.Side.Ask]) ixs.push(kitIx(phx.forceCancelOrders({ ...base, authority: auth, trader: t.trader, side })));
    ixs.push(kitIx(phx.evictSeat({ ...base, authority: auth, trader: t.trader })));
    if (deposit > 0n && !a.makers.some((m) => m.address === t.trader)) ixs.push(transferSol({ from: auth, to: t.trader, lamports: deposit }));
    sigs[`evict_${t.trader.slice(0, 6)}`] = await sendTx(`${a.label} retire + evict ${t.trader.slice(0, 6)}`, a.authority, ixs);
  }

  // 3. Paused -> Closed -> Tombstoned (lamports to the authority)
  const now = phx.decodeMarketHeader((await getAccount(a.market))!.data).status;
  const steps: phx.MarketStatus[] = [];
  if (now === phx.MarketStatus.Active) steps.push(phx.MarketStatus.Paused, phx.MarketStatus.Closed);
  else if (now === phx.MarketStatus.PostOnly || now === phx.MarketStatus.Paused) steps.push(phx.MarketStatus.Closed);
  steps.push(phx.MarketStatus.Tombstoned);
  sigs.tombstone = await sendTx(
    `${a.label} pause/close/tombstone`,
    a.authority,
    steps.map((status) =>
      kitIx(phx.changeMarketStatus({ authority: auth, market: a.market, status, receiver: status === phx.MarketStatus.Tombstoned ? auth : undefined })),
    ),
  );
  const end = (await getAccount(auth))?.lamports ?? 0n;
  return { sigs, recovered: end - start };
}
