// Phoenix market lifecycle for embr: create (seeded address, idempotent), activate, approve the
// maker seat, and the full tombstone (docs/PHOENIX.md section 8). Built only with @embr/phoenix.
import * as phx from "@embr/phoenix";
import type { KeyPairSigner } from "@solana/kit";
import { getAccount, getAccounts, rentExempt, sendTx } from "./chain";
import { kitIx } from "./embr";
import { ata, createAccountWithSeed, createAtaIdempotent, seededAddress } from "./spl";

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
}): Promise<EnsureMarketResult> {
  const auth = a.authority.address;
  const market = await marketAddress(auth, a.seed);
  const sigs: Record<string, string> = {};
  let acct = await getAccount(market);
  if (!acct) {
    const lamports = await rentExempt(phx.EMBR_MARKET.space);
    sigs.init = await sendTx(`${a.label} create+init market`, a.authority, [
      createAccountWithSeed({
        payer: auth,
        newAccount: market,
        base: auth,
        seed: a.seed,
        lamports,
        space: phx.EMBR_MARKET.space,
        owner: phx.PHOENIX_PROGRAM_ID,
      }),
      kitIx(phx.initializeMarket({ market, marketCreator: auth, baseMint: a.baseMint, quoteMint: a.quoteMint })),
    ], { cuLimit: 400_000 });
    acct = await getAccount(market);
  }
  if (!acct) throw new Error(`${a.label}: market ${market} missing after init`);
  const header = phx.decodeMarketHeader(acct.data);
  if (header.baseMint !== a.baseMint || header.quoteMint !== a.quoteMint) {
    throw new Error(`${a.label}: market ${market} has other mints`);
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
  return { market, sigs };
}

/** Status of a market account, or null when it is gone (tombstoned accounts are emptied). */
export async function marketStatus(market: string): Promise<number | null> {
  const acct = await getAccount(market);
  if (!acct || acct.data.length < phx.MARKET_HEADER_SIZE) return null;
  return phx.decodeMarketHeader(acct.data).status;
}

/**
 * Full tombstone. `makers` = signers we hold for registered traders (they cancel + withdraw
 * themselves); any other registered trader must have no resting orders and is evicted by the
 * authority (its leftover free funds go to its ATAs, created if missing). Returns the signatures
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
    if (t.baseLotsLocked > 0n || t.quoteLotsLocked > 0n) {
      throw new Error(`${a.label}: trader ${t.trader} still has resting orders; cannot evict`);
    }
    const seat = phx.getSeatAddress(a.market, t.trader);
    const [seatAcct, baseAta, quoteAta] = await getAccounts([seat, ata(t.trader, h.baseMint), ata(t.trader, h.quoteMint)]);
    const ixs = [];
    if (!baseAta) ixs.push(createAtaIdempotent({ payer: auth, owner: t.trader, mint: h.baseMint }));
    if (!quoteAta) ixs.push(createAtaIdempotent({ payer: auth, owner: t.trader, mint: h.quoteMint }));
    const st = seatAcct ? Number(new DataView(seatAcct.data.buffer, seatAcct.data.byteOffset).getBigUint64(SEAT_STATUS_OFFSET, true)) : -1;
    if (st === phx.SeatApprovalStatus.Approved) {
      ixs.push(kitIx(phx.changeSeatStatus({ authority: auth, market: a.market, trader: t.trader, status: phx.SeatApprovalStatus.Retired })));
    }
    ixs.push(kitIx(phx.evictSeat({ ...base, authority: auth, trader: t.trader })));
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
