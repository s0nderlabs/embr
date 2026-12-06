import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  EMBR_MARKET,
  SelfTradeBehavior,
  FailedMultipleLimitOrderBehavior,
  MarketStatus,
  PHOENIX_LOG_AUTHORITY,
  SeatApprovalStatus,
  Side,
  base58Decode,
  base58Encode,
  buildUserBuy,
  buildUserSell,
  cancelAllOrders,
  changeMarketStatus,
  changeSeatStatus,
  decodeMarket,
  evictSeat,
  findProgramAddress,
  getAssociatedTokenAddress,
  getLogAuthority,
  getSeatAddress,
  getVaultAddress,
  initializeMarket,
  marketAccountSize,
  placeLimitOrder,
  placeMultiplePostOnlyOrders,
  requestSeatAuthorized,
  sha256,
  swap,
  toLegacyKeys,
  walkBook,
  withdrawFunds,
  type PhoenixInstruction,
} from "../src";

const here = (p: string) => new URL(p, import.meta.url);
const oracle = JSON.parse(readFileSync(here("./fixtures/oracle.json"), "utf8"));
const K = oracle.keys as Record<string, string>;

function expectSame(name: string, ix: PhoenixInstruction) {
  const want = oracle.ix[name];
  expect(want).toBeDefined();
  expect(ix.programAddress).toBe(want.program);
  expect(toLegacyKeys(ix)).toEqual(want.keys);
  expect(Buffer.from(ix.data).toString("base64")).toBe(want.data);
}

describe("crypto", () => {
  test("sha256 known answers", () => {
    const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
    expect(hex(sha256(new Uint8Array()))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(hex(sha256(new TextEncoder().encode("abc")))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const long = new Uint8Array(1000).map((_, i) => i & 0xff);
    expect(hex(sha256(long))).toBe(new Bun.CryptoHasher("sha256").update(long).digest("hex"));
  });
  test("base58 round trip", () => {
    for (const k of Object.values(K)) expect(base58Encode(base58Decode(k))).toBe(k);
    expect(base58Encode(new Uint8Array(32))).toBe("11111111111111111111111111111111");
  });
  test("PDAs match the phoenix-v1 crate", () => {
    expect(getVaultAddress(K.market!, K.base!)).toBe(oracle.pdas.baseVault);
    expect(getVaultAddress(K.market!, K.quote!)).toBe(oracle.pdas.quoteVault);
    expect(getSeatAddress(K.market!, K.trader!)).toBe(oracle.pdas.seat);
    expect(getLogAuthority()).toBe(oracle.pdas.logAuthority);
    expect(getLogAuthority()).toBe(PHOENIX_LOG_AUTHORITY);
    expect(getAssociatedTokenAddress(K.trader!, K.base!)).toBe(oracle.pdas.traderBaseAta);
    expect(getAssociatedTokenAddress(K.trader!, K.quote!)).toBe(oracle.pdas.traderQuoteAta);
  });
  test("prototype Exec PDAs (Rust LiteSVM test uses the same seeds)", () => {
    const prog = "2xpwG6L7XQMa6EQ9uaS3NjfeWesoBCZHqYFQyh1R6M5k";
    const [exec, bump] = findProgramAddress(["exec"], prog);
    expect(exec.length).toBeGreaterThan(30);
    expect(bump).toBeLessThanOrEqual(255);
  });
});

describe("encoders match phoenix-v1 0.2.4 byte for byte", () => {
  const t = { market: K.market!, trader: K.trader!, baseMint: K.base!, quoteMint: K.quote! };
  test("InitializeMarket (embr convention)", () => {
    expectSame("initializeMarket", initializeMarket({ market: K.market!, marketCreator: K.authority!, baseMint: K.base!, quoteMint: K.quote! }));
  });
  test("InitializeMarket (all fields)", () => {
    expectSame(
      "initializeMarketOther",
      initializeMarket({
        market: K.market!,
        marketCreator: K.authority!,
        baseMint: K.base!,
        quoteMint: K.quote!,
        bidsSize: 1024n,
        asksSize: 2048n,
        numSeats: 4096n,
        numQuoteLotsPerQuoteUnit: 100_000n,
        numBaseLotsPerBaseUnit: 1_000n,
        tickSizeInQuoteLotsPerBaseUnit: 1n,
        takerFeeBps: 5,
        feeCollector: K.trader!,
        rawBaseUnitsPerBaseUnit: 1000,
      }),
    );
  });
  test("ChangeMarketStatus, every status", () => {
    for (const s of ["Active", "PostOnly", "Paused", "Closed", "Tombstoned"] as const) {
      expectSame(`changeMarketStatus${s}`, changeMarketStatus({ authority: K.authority!, market: K.market!, status: MarketStatus[s] }));
    }
  });
  test("RequestSeatAuthorized", () => {
    expectSame("requestSeatAuthorized", requestSeatAuthorized({ authority: K.authority!, payer: K.payer!, market: K.market!, trader: K.trader! }));
  });
  test("ChangeSeatStatus, every status", () => {
    for (const s of ["NotApproved", "Approved", "Retired"] as const) {
      expectSame(`changeSeatStatus${s}`, changeSeatStatus({ authority: K.authority!, market: K.market!, trader: K.trader!, status: SeatApprovalStatus[s] }));
    }
  });
  test("EvictSeat", () => {
    expectSame("evictSeat", evictSeat({ ...t, authority: K.authority! }));
  });
  test("PlaceLimitOrder: post-only default, limit default, post-only custom accounts", () => {
    expectSame("placeLimitOrderPostOnly", placeLimitOrder({ ...t, side: Side.Ask, priceInTicks: 460n, numBaseLots: 1000n }));
    expectSame("placeLimitOrderLimit", placeLimitOrder({ ...t, kind: "limit", side: Side.Bid, priceInTicks: 455n, numBaseLots: 250n }));
    expectSame(
      "placeLimitOrderPostOnlyCustom",
      placeLimitOrder({
        ...t,
        baseAccount: K.baseAcct,
        quoteAccount: K.quoteAcct,
        side: Side.Bid,
        priceInTicks: 449n,
        numBaseLots: 7n,
        clientOrderId: 42n,
        rejectPostOnly: false,
      }),
    );
  });
  test("PlaceMultiplePostOnlyOrders", () => {
    expectSame(
      "placeMultiplePostOnly",
      placeMultiplePostOnlyOrders({
        ...t,
        bids: [
          { priceInTicks: 450n, sizeInBaseLots: 1000n },
          { priceInTicks: 445n, sizeInBaseLots: 500n },
        ],
        asks: [{ priceInTicks: 460n, sizeInBaseLots: 1000n }],
      }),
    );
    expectSame(
      "placeMultiplePostOnlyAmend",
      placeMultiplePostOnlyOrders({
        ...t,
        bids: [{ priceInTicks: 450n, sizeInBaseLots: 1n, lastValidSlot: 123n, lastValidUnixTimestampInSeconds: 1_765_000_000n }],
        asks: [],
        clientOrderId: 7n,
        failedBehavior: FailedMultipleLimitOrderBehavior.SkipOnInsufficientFundsAndAmendOnCross,
      }),
    );
  });
  test("CancelAllOrders and WithdrawFunds", () => {
    expectSame("cancelAllOrders", cancelAllOrders(t));
    expectSame("withdrawFunds", withdrawFunds(t));
    expectSame("withdrawFundsCustom", withdrawFunds({ ...t, baseLotsToWithdraw: 300n, quoteLotsToWithdraw: 12_345n }));
  });
  test("Swap IOC full fill, buy and sell", () => {
    expectSame("swapBuy", swap({ ...t, side: Side.Bid, priceInTicks: 465n, numBaseLots: 400n }));
    expectSame("swapSell", swap({ ...t, baseAccount: K.baseAcct, quoteAccount: K.quoteAcct, side: Side.Ask, priceInTicks: 440n, numBaseLots: 200n }));
    const d = swap({ ...t, side: Side.Bid, priceInTicks: 465n, numBaseLots: 400n }).data;
    expect(d.length).toBe(65);
  });
});

describe("market decoder", () => {
  const raw = new Uint8Array(gunzipSync(readFileSync(here("./fixtures/market-EaRhx-devnet.bin.gz"))));
  test("account size formula", () => {
    expect(marketAccountSize(512, 512, 128)).toBe(EMBR_MARKET.space);
    expect(raw.length).toBe(EMBR_MARKET.space);
  });
  // The Dec 5 devnet proof market: admin posted 10 Long @ $4.60, a taker bought 4.
  test("real devnet market EaRhx...: header", () => {
    const m = decodeMarket(raw);
    expect(m.header.statusName).toBe("Active");
    expect(m.header.bidsSize).toBe(512);
    expect(m.header.numSeats).toBe(128);
    expect(m.header.baseLotSize).toBe(10_000n);
    expect(m.header.quoteLotSize).toBe(1n);
    expect(m.header.tickSizeInQuoteAtomsPerBaseUnit).toBe(10_000n);
    expect(m.header.baseDecimals).toBe(6);
    expect(m.header.quoteDecimals).toBe(6);
    expect(m.header.authority).toBe("Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
    expect(m.header.baseVault).toBe(getVaultAddress("EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V", m.header.baseMint));
    expect(m.header.quoteVault).toBe(getVaultAddress("EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V", m.header.quoteMint));
    expect(m.market.baseLotsPerBaseUnit).toBe(100n);
    expect(m.market.tickSizeInQuoteLotsPerBaseUnit).toBe(10_000n);
    expect(m.market.takerFeeBps).toBe(0n);
  });
  test("real devnet market EaRhx...: book and traders", () => {
    const m = decodeMarket(raw);
    expect(m.book.bids).toEqual([]);
    expect(m.book.asks.length).toBe(1);
    const a = m.book.asks[0]!;
    expect(a.priceInTicks).toBe(460n);
    expect(a.price).toBe(4_600_000n);
    expect(a.sizeInBaseLots).toBe(600n);
    expect(a.size).toBe(6_000_000n);
    expect(a.sizeUnits).toBe(6);
    expect(m.book.bestAsk).toBe(4_600_000n);
    expect(m.book.bestBid).toBeNull();
    const maker = m.traders.find((x) => x.trader === "Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
    expect(maker).toBeDefined();
    expect(maker!.baseLotsLocked).toBe(600n);
    expect(maker!.quoteLotsFree).toBe(18_400_000n); // proceeds of the 4 @ $4.60 sale, unwithdrawn
    expect(m.traders.length).toBe(2);
  });
  test("walkBook and user swap helper", () => {
    const m = decodeMarket(raw);
    const f = walkBook(m.book, m.header, "buy", 4_000_000n, 4_650_000n);
    expect(f).toEqual({ filled: 4_000_000n, quote: 18_400_000n, worstPrice: 4_600_000n, full: true });
    expect(walkBook(m.book, m.header, "buy", 7_000_000n).full).toBe(false);
    expect(walkBook(m.book, m.header, "buy", 1_000_000n, 4_590_000n).filled).toBe(0n);
    // Off-lot sizes round down to whole base lots and never report a full fill.
    const off = walkBook(m.book, m.header, "buy", 4_005_000n, 4_650_000n);
    expect(off).toEqual({ filled: 4_000_000n, quote: 18_400_000n, worstPrice: 4_600_000n, full: false });
    // raw_base_units_per_base_unit scales the base unit Phoenix prices against.
    expect(walkBook(m.book, { ...m.header, rawBaseUnitsPerBaseUnit: 1000 }, "buy", 4_000_000n, 4_650_000n).quote).toBe(18_400n);

    const market = "EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V";
    const buy = buildUserBuy({ market, header: m.header, trader: K.trader!, takerFeeBps: m.market.takerFeeBps, q: 4_000_000n, p: 4_655_000n });
    expect(buy.numBaseLots).toBe(400n);
    expect(buy.priceInTicks).toBe(465n); // rounded down for a buy
    expect(buy.quoteBound).toBe(18_600_000n);
    const same = swap({
      market,
      trader: K.trader!,
      baseMint: m.header.baseMint,
      quoteMint: m.header.quoteMint,
      side: Side.Bid,
      priceInTicks: 465n,
      numBaseLots: 400n,
      selfTradeBehavior: SelfTradeBehavior.CancelProvide,
    });
    expect(buy.instruction).toEqual(same);
    const sell = buildUserSell({ market, header: m.header, trader: K.trader!, takerFeeBps: 0n, q: 2_000_000n, p: 4_401_000n });
    expect(sell.priceInTicks).toBe(441n); // rounded up for a sell
    expect(sell.quoteBound).toBe(8_820_000n);
    expect(() => buildUserBuy({ market, header: m.header, trader: K.trader!, takerFeeBps: 0n, q: 4_000_001n, p: 4_650_000n })).toThrow();
    // A 5 bps taker fee raises a buy's bound and lowers a sell's (plus one quote lot of slack).
    const fb = buildUserBuy({ market, header: m.header, trader: K.trader!, takerFeeBps: 5n, q: 4_000_000n, p: 4_650_000n });
    expect(fb.quoteBound).toBe(18_600_000n + 9_300n + 1n);
    const fs = buildUserSell({ market, header: m.header, trader: K.trader!, takerFeeBps: 5n, q: 2_000_000n, p: 4_401_000n });
    expect(fs.quoteBound).toBe(8_820_000n - 4_410n - 1n);
  });
});

describe("open book: Seat Manager + user orders", async () => {
  const P = await import("../src");
  const raw = new Uint8Array(gunzipSync(readFileSync(here("./fixtures/market-EaRhx-devnet.bin.gz"))));
  // AU3Vjz... was the Dec 7 throwaway open-book market: the Seat Manager program created both PDAs
  // on devnet at these addresses (checked with getAccountInfo, owner PSMx... / system).
  const OPEN = "AU3Vjz5fGunpJeSBKdxmfBb4Toa6YJZ6Z7Vez5pZfQ5U";
  test("Seat Manager PDAs match the ones the program created on devnet", () => {
    expect(P.getSeatManagerAddress(OPEN)).toBe("BQG3DjrEF2f2EnQNmynJqTuXRJ6mVJA2ai1JNYNRRPQU");
    expect(P.getSeatDepositCollectorAddress(OPEN)).toBe("BMQUso1pTBxzieRcycj7AJLHZwpiPQ6rE8XE3YNbxN8V");
  });
  test("open-market size: 512/512/1153 (bids + asks + 1 + 128 DMMs)", () => {
    expect(P.EMBR_OPEN_MARKET.numSeats).toBe(512n + 512n + 1n + 128n);
    expect(marketAccountSize(512, 512, 1153)).toBe(P.EMBR_OPEN_MARKET.space);
  });
  test("instruction bytes", () => {
    const a = "Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6";
    const ns = P.nameSuccessor({ market: OPEN, authority: a, successor: P.getSeatManagerAddress(OPEN) });
    expect(ns.data[0]).toBe(102);
    expect(ns.data.length).toBe(33);
    expect(P.claimAuthority({ market: OPEN, successor: a }).data).toEqual(Uint8Array.of(101));
    const fc = P.forceCancelOrders({ market: OPEN, authority: a, trader: a, baseMint: a, quoteMint: a, side: P.Side.Ask });
    expect([...fc.data]).toEqual([107, 1, 0, 0, 0]);
    expect(fc.accounts.length).toBe(11);
    const cm = P.cancelMultipleOrdersById({ market: OPEN, trader: a, baseMint: a, quoteMint: a, orders: [{ side: P.Side.Bid, priceInTicks: 400n, orderSequenceNumber: 7n }] });
    expect(cm.data.length).toBe(1 + 4 + 17);
    expect([...cm.data.slice(0, 6)]).toEqual([10, 1, 0, 0, 0, 0]);
    const cs = P.smClaimSeat({ market: OPEN, trader: a });
    expect(cs.programAddress).toBe(P.SEAT_MANAGER_PROGRAM_ID);
    expect([...cs.data]).toEqual([1]);
    expect(cs.accounts.length).toBe(9);
    expect(cs.accounts[7]!.address).toBe(P.getSeatAddress(OPEN, a));
    expect([...P.smNameMarketAuthoritySuccessor({ market: OPEN, authority: a, successor: a }).data.slice(0, 1)]).toEqual([9]);
  });
  test("decodeOrders: per-order view sums to the L2 book, owners resolved", () => {
    const m = decodeMarket(raw, { depth: Infinity });
    const all = P.decodeOrders(raw);
    const asks = all.filter((o) => o.side === "ask");
    expect(asks.reduce((t, o) => t + o.numBaseLots, 0n)).toBe(m.book.asks.reduce((t, l) => t + l.sizeInBaseLots, 0n));
    for (const o of all) expect(m.traders.some((t) => t.trader === o.trader)).toBe(true);
    const one = all[0]!.trader;
    expect(P.decodeOrders(raw, { trader: one }).every((o) => o.trader === one)).toBe(true);
    expect(P.decodeOrders(raw, { trader: "11111111111111111111111111111111" })).toEqual([]);
  });
});
