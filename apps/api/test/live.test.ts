// Live API: decoding of recorded devnet accounts and transactions, route builders, previews,
// event ingestion and the SSE ring. No network: everything runs on recorded bytes.
import { describe, expect, test } from "bun:test";
import {
  getAllowanceCreatedEventEncoder,
  getAllowanceRevokedEventEncoder,
  getApprovalExecutedEventEncoder,
  getApprovalRequestedEventEncoder,
  getFixPostedEventEncoder,
  getPositionOpenedEventEncoder,
} from "@embr/client/src/generated";
import type { Address } from "@solana/kit";
import { decodeProgramAccounts, latestFix } from "../src/live/chain";
import { customErrorCode, decodeEventBytes, parseProgramEvents, programErrorName } from "../src/live/events";
import { swapFills } from "../src/live/fills";
import { stamp, txPayloads, visible } from "../src/live/ingest";
import { exitPreview, intentPreview, tradePreview } from "@embr/client/src/previews";
import { Relay } from "../src/live/relay";
import * as V from "../src/live/views";
import { AGENT, ALLOWANCE, APPROVAL, DEMO, INTENT, MARKET, NOW, OWNER, POSITION, PROGRAM_ID, SERIES, VIEW, loadRecorded, loadTx, scenarioState } from "./live.helpers";

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

describe("recorded devnet accounts", () => {
  const snap = decodeProgramAccounts(loadRecorded().accounts);

  test("Config decodes with the real admin, tUSD mint and faucet params", () => {
    expect(snap.config?.admin).toBe("Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
    expect(snap.config?.usdMint).toBe("7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC");
    expect(snap.config?.phoenixProgram).toBe("PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");
    expect(snap.config?.dripPeriodSecs).toBeGreaterThan(0);
    expect(snap.execFound).toBe(true);
    expect(snap.unknown).toBe(0);
  });

  test("zero-copy GpuIndex decodes: ids, clocks and the method hash line up", () => {
    const ids = snap.gpus.map((g) => g.id).sort();
    expect(ids).toEqual(["B200", "H100", "H200", "dH100"]);
    for (const g of snap.gpus) {
      expect(g.methodHash).toBe("3d79b19f89a94d2b40d6e5294d7806bb93295dc92ae669807d7d56005f5e8fbb");
      expect(g.ring.length).toBe(96);
      expect(g.posters.length).toBe(2);
    }
    const h100 = snap.gpus.find((g) => g.id === "H100")!;
    expect(h100.demo).toBe(false);
    expect(h100.daySecs).toBe(86_400);
    expect(h100.firstDay).toBe(20793); // Dec 6 2026
    const d = snap.gpus.find((g) => g.id === "dH100")!;
    expect(d.demo).toBe(true);
    expect(d.daySecs).toBe(600);
    expect(d.epochDay).toBe(20727);
  });
});

describe("views on the demo-month scenario", () => {
  const st = scenarioState();

  test("config lists real GPUs first, then the demo clock, and the series tokens", () => {
    const c = V.configView(st, VIEW, NOW);
    expect(c.gpus.map((g) => g.id)).toEqual(["H100", "H200", "B200", "dH100"]);
    expect(c.demoId).toBe("dH100");
    expect(c.mock).toBe(false);
    expect(c.usdMint).toBe("7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC");
    expect(c.tokens.find((t) => t.series === SERIES && t.side === "long")?.symbol).toBe("dH100OCT26L");
    const d = c.gpus.find((g) => g.id === "dH100")!;
    expect(d.nextFixTs).toBe(DEMO.epochTs + 6 * 600 + 5); // day 6 ends, then the fix
    for (const g of c.gpus) expect(g.nextFixTs).toBeGreaterThan(NOW);
  });

  test("series k follows the program's sync: 2 applied on-chain, 5 ended days posted", () => {
    const it = V.seriesItem(st, st.seriesByAddr.get(SERIES)!, NOW)!;
    expect(it.k).toBe(5);
    expect(it.s).toBe("23060000");
    expect(it.status).toBe("active");
    expect(it.markets.long).toBe(MARKET);
    expect(it.markets.short).toBeNull();
    // fair = floor((S + (N - k) * clamp(4.70)) / N) = (23.06 + 26 * 4.70) / 31
    expect(it.fair).toBe("4685806");
    expect(it.quote.longPrice).toBe("4600000"); // the real market's single ask
    expect(it.quote.bid).toBe("4685806"); // no bids: falls back to fair
    expect(it.quote.fresh).toBe(false);
    const det = V.seriesDetail(st, SERIES, NOW)!;
    expect(det.fixes.map((f) => f.x)).toEqual(DEMO.values.map(String));
    expect(det.fixes[3]!.writer).toBe("standby");
    expect(det.fixes[0]!.writer).toBe("cre");
  });

  test("positions: owed and claimable at the synced k", () => {
    const [p] = V.positionsOf(st, OWNER, NOW);
    expect(p!.address).toBe(POSITION);
    // floor(10e6 * (23.06e6 + 26 * 2.25e6) / 31e6)
    expect(p!.owed).toBe("26309677");
    expect(p!.claimable).toBe(String(26_309_677 - 24_012_903));
    expect(p!.daily).toBe(true);
    expect(p!.nextPayTs).toBeGreaterThan(NOW);
  });

  test("index today and history for the demo clock", () => {
    const t = V.indexToday(st, VIEW, "dH100", NOW, null)!;
    expect(t.day).toBe(DEMO.epochDay + 4);
    expect(t.value).toBe("4700000");
    expect(t.prevValue).toBe("4550000");
    expect(t.writer).toBe("cre");
    expect(t.evidenceUrl).toBe(`https://files.embr.s0nderlabs.com/evidence/demo/${SERIES}/${DEMO.epochDay + 4}.json`);
    const h = V.indexHistory(st, "dH100")!;
    expect(h.points.map((p) => p.value)).toEqual(DEMO.values.map(String));
    expect(h.points.every((p) => !p.seeded)).toBe(true);
    expect(V.indexToday(st, VIEW, "H100", NOW, null)).toBeNull(); // no fix posted yet
  });

  test("real GPU history = seeded points (pre-launch) with their gaps", () => {
    const h = V.indexHistory(st, "H100")!;
    expect(h.points.length).toBe(50);
    expect(h.points.every((p) => p.seeded)).toBe(true);
    expect(h.points[0]!.date).toBe("2026-10-01");
    expect(h.gaps).toContainEqual({ from: 20777, to: 20791 }); // Nov 20 to Dec 4: nothing archived
  });

  test("intents, allowances and approvals", () => {
    const [i] = V.intentsOf(st, OWNER, NOW);
    expect(i!.address).toBe(INTENT);
    expect(i!.state).toBe("open");
    expect(i!.triggerKind).toBe("below");
    const [a] = V.allowancesOf(st, VIEW, OWNER, NOW);
    expect(a!.address).toBe(ALLOWANCE);
    expect(a!.state).toBe("active");
    expect(a!.pendingApprovals).toEqual([APPROVAL]);
    const ap = V.approvalView(st, APPROVAL, NOW)!;
    expect(ap.owner).toBe(OWNER);
    expect(ap.state).toBe("pending");
    expect(ap.preview.ok).toBe(true);
    expect(ap.preview.cost).toBe("13800000"); // 3 tokens at $4.60
  });

  test("book from the real Phoenix market, trades empty, holdings valued", () => {
    const b = V.bookView(st, SERIES, "long", NOW)!;
    expect(b.asks).toEqual([{ price: "4600000", size: "6000000" }]);
    expect(b.bids).toEqual([]);
    const short = V.bookView(st, SERIES, "short", NOW)!;
    expect(short.market).toBeNull();
    expect(V.tradesView(st, SERIES, undefined, 50)).toEqual([]);
    const h = V.holdingsView(st, OWNER, new Map([["7tNVHBi11og11H8ZFNQo4mwmnQvg51YkNYJcGPSgPNzC", 5_000_000n], [st.seriesByAddr.get(SERIES)!.longMint, 2_000_000n]]), 1_000_000_000n, NOW);
    expect(h.tusd).toBe("5000000");
    expect(h.series[0]!.longValue).toBe(String((2_000_000n * 4_685_806n) / 1_000_000n)); // no bid: fair
  });
});

describe("previews (client previews.ts on the live index)", () => {
  const st = scenarioState();
  const se = st.seriesByAddr.get(SERIES)!;
  const ctx = V.tradeContext(st, se, NOW);

  test("buy 4 Long fills on the real book", () => {
    const p = tradePreview(ctx, { side: "long", action: "buy", q: 4_000_000n, daily: true });
    expect(p.ok).toBe(true);
    expect(p.cost).toBe("18400000");
    expect(p.avgPrice).toBe("4600000");
    expect(p.maxFillable).toBe("6000000");
    expect(p.feeUsd).toBe("0");
    expect(BigInt(p.dailyPayEstimate)).toBeGreaterThan(0n);
  });

  test("too big: money fields describe what can fill, never the full size", () => {
    const p = tradePreview(ctx, { side: "long", action: "buy", q: 1_000_000_000_000n });
    expect(p.ok).toBe(false);
    expect(p.error).toBe("NotEnoughLiquidity");
    expect(p.maxFillable).toBe("6000000");
    expect(p.cost).toBe("27600000"); // 6 tokens, not 1M tokens
    expect(BigInt(p.bestCase)).toBeLessThan(100_000_000n);
  });

  test("a limit below the ask is SlippageTooHigh, a short side with no market is BadMarket", () => {
    expect(tradePreview(ctx, { side: "long", action: "buy", q: 1_000_000n, limit: 4_500_000n }).error).toBe("SlippageTooHigh");
    expect(tradePreview(ctx, { side: "short", action: "buy", q: 1_000_000n }).error).toBe("BadMarket");
  });

  test("lot and zero checks", () => {
    expect(tradePreview(ctx, { side: "long", action: "buy", q: 5n }).error).toBe("NotTradeLot");
    expect(tradePreview(ctx, { side: "long", action: "buy", q: 0n }).error).toBe("ZeroAmount");
    const final = { ...ctx, series: { ...ctx.series, k: ctx.series.n } };
    expect(tradePreview(final, { side: "long", action: "buy", q: 10_000n }).error).toBe("MonthFinal");
  });

  test("intent escrow and refund", () => {
    const p = intentPreview(ctx, { side: "long", q: 4_000_000n, maxPrice: 4_650_000n, expiry: NOW + 60 });
    expect(p.ok).toBe(true);
    expect(p.escrowUsd).toBe("18600000");
    expect(p.refundOnExecute).toBe("200000");
    expect(intentPreview(ctx, { side: "long", q: 4_000_000n, maxPrice: 4_650_000n, expiry: NOW - 1 }).error).toBe("IntentExpired");
    expect(intentPreview(ctx, { side: "long", q: 4_000_000n, maxPrice: 4_655_000n, expiry: NOW + 60 }).error).toBe("BadParams"); // off the cent tick
  });

  test("exit needs tUSD >= paid; an unknown balance is not InsufficientFunds", () => {
    const pos = st.snap.positions[0]!;
    const r = { side: pos.side, q: pos.q, paid: pos.paid, closed: pos.closed };
    const e = exitPreview({ ...ctx, balances: { usd: 1_000_000n } }, r);
    expect(e.ok).toBe(false);
    expect(e.error).toBe("InsufficientFunds");
    expect(e.needsUsd).toBe(String(pos.paid - 1_000_000n));
    const u = exitPreview(ctx, r);
    expect(u.error).toBe("NotEnoughLiquidity"); // the real market has no bids
    expect(u.needsUsd).toBeUndefined();
  });
});

describe("events and fills from transactions", () => {
  const st = scenarioState();
  const dh = st.gpuById.get("dH100")!;

  const fixData = new Uint8Array(
    getFixPostedEventEncoder().encode({ gpu: dh.address as Address, day: DEMO.epochDay + 5, value: 4_710_000, status: 0, flags: 2, n: 5, fresh: 5, heldMask: 0, evidenceHash: new Uint8Array(32).fill(9) }),
  );
  const openData = new Uint8Array(
    getPositionOpenedEventEncoder().encode({ series: SERIES as Address, position: POSITION as Address, owner: "5fUn927ABqbn497m6anZgrRHD3dDm3aEjeKQt5C5cU8H" as Address, payee: OWNER as Address, side: 0, q: 1_000_000n, paidNow: 2_000_000n }),
  );

  test("only events logged while embr is the running program count", () => {
    const logs = [
      `Program ${PROGRAM_ID} invoke [1]`,
      "Program log: Instruction: PostFix",
      `Program data: ${b64(fixData)}`,
      "Program PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY invoke [2]",
      `Program data: ${b64(fixData)}`, // logged by another program: ignored
      "Program PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY success",
      `Program data: ${b64(openData)}`,
      `Program ${PROGRAM_ID} consumed 9000 of 200000 compute units`,
      `Program ${PROGRAM_ID} success`,
    ];
    const evs = parseProgramEvents(logs, PROGRAM_ID);
    expect(evs.map((e) => e.name)).toEqual(["FixPosted", "PositionOpened"]);
    expect(decodeEventBytes(new Uint8Array(12))).toBeNull();
  });

  test("recorded devnet program txs (initialize, set_roles, register_gpu) carry no SSE events", () => {
    const { txs } = loadTx("devnet-txs");
    let n = 0;
    for (const tx of txs) n += parseProgramEvents(tx.meta.logMessages, PROGRAM_ID).length;
    expect(txs.length).toBeGreaterThan(0);
    expect(n).toBe(0);
  });

  test("Phoenix fills from recorded devnet swaps (user and PDA trader)", () => {
    const [u] = swapFills(loadTx("tx-user-buy"));
    expect(u!.takerSide).toBe("buy");
    expect(u!.size).toBe(1_000_000n);
    expect(u!.quote).toBe(4_600_000n); // quote balance 10.00 -> 5.40: paid $4.60 at the $4.60 ask
    expect(u!.price).toBe(4_600_000n);
    expect(u!.trader).toBe("5fUn927ABqbn497m6anZgrRHD3dDm3aEjeKQt5C5cU8H");
    const [b] = swapFills(loadTx("tx-cpi-buy"));
    expect(b!.size).toBe(4_000_000n);
    expect(b!.quote).toBe(18_400_000n);
    expect(b!.price).toBe(4_600_000n);
    // stream_out / buy_and_deliver move the bought tokens out in the same tx: the trader's own
    // base account nets to zero, the market's vaults still show the fill
    const daily = loadTx("tx-user-buy");
    for (const bal of daily.meta.postTokenBalances) if (bal.accountIndex === 3) bal.uiTokenAmount.amount = "0";
    const [d] = swapFills(daily);
    expect(d!.size).toBe(1_000_000n);
    expect(d!.quote).toBe(4_600_000n);
    const [s] = swapFills(loadTx("tx-cpi-sell"));
    expect(s!.takerSide).toBe("sell");
    expect(s!.size).toBe(2_000_000n);
    expect(s!.price).toBe(4_500_000n);
  });

  test("txPayloads: fix_posted with writer + a user buy that opened a daily position", () => {
    const fill = { ...swapFills(loadTx("tx-user-buy"))[0]!, market: MARKET };
    const pl = txPayloads(st, { signature: "SIG1", slot: 10, ts: NOW, events: parseProgramEvents([`Program ${PROGRAM_ID} invoke [1]`, `Program data: ${b64(fixData)}`, `Program data: ${b64(openData)}`, `Program ${PROGRAM_ID} success`], PROGRAM_ID), fills: [fill] }, { webBase: VIEW.webBase });
    expect(pl.map((p) => p.type)).toEqual(["bought", "fix_posted", "position_opened"]);
    expect(pl[0]).toMatchObject({ series: SERIES, side: "long", owner: fill.trader, q: "1000000", price: "4600000", cost: "4600000", daily: true, position: POSITION, venue: "phoenix" });
    expect(pl[1]).toMatchObject({ gpu: "dH100", day: DEMO.epochDay + 5, value: "4710000", status: "full", writer: "cre", late: false, evidenceHash: "09".repeat(32) });
    expect(st.trades.get(MARKET)?.[0]).toMatchObject({ price: "4600000", size: "1000000", takerSide: "buy", signature: "SIG1" });
    expect(st.fixSignature("dH100", DEMO.epochDay + 5)).toBe("SIG1");
    const entries = stamp({ signature: "SIG1", slot: 10, ts: NOW }, pl);
    expect(entries.map((e) => e.id)).toEqual(["10:SIG1:0", "10:SIG1:1", "10:SIG1:2"]);
    // wallet filter: a stranger sees the public fix only
    expect(entries.filter((e) => visible(e.ev, "Stranger1111111111111111111111111111111111")).map((e) => e.ev.type)).toEqual(["fix_posted"]);
    expect(entries.filter((e) => visible(e.ev, fill.trader)).length).toBe(3);
  });

  test("program error names from custom codes", () => {
    expect(programErrorName(6000)).toBe("NotAdmin");
    expect(programErrorName(6038)).toBe("ApprovalExpired");
    expect(programErrorName(6039)).toBe("FaucetCooldown");
    expect(customErrorCode("Program failed: custom program error: 0x1797")).toBe(6039);
    expect(customErrorCode({ InstructionError: [0, { Custom: 6039 }] })).toBe(6039);
  });
});

describe("relay ring", () => {
  test("push, replay after an id, resync when the id is gone, wallet fan-out", async () => {
    const st = scenarioState();
    const relay = new Relay(st, { wsUrl: null, webBase: VIEW.webBase });
    const got: string[] = [];
    relay.subscribers.add({ wallet: OWNER, send: (e) => got.push(e.ev.type) });
    const tx = { slot: 20, blockTime: NOW, transaction: { signatures: ["SIGX"], message: { accountKeys: [], instructions: [] } }, meta: { err: null, logMessages: [] } };
    expect(await relay.ingestTx(tx, { refresh: false })).toEqual([]); // nothing to say
    relay.push(stamp({ signature: "A", slot: 1, ts: NOW }, [{ type: "fix_carried", gpu: "dH100", day: 1, value: "1" }, { type: "claimed", series: SERIES, position: POSITION, payee: OWNER, amount: "5", owedTotal: "5" }]));
    relay.push(stamp({ signature: "B", slot: 2, ts: NOW }, [{ type: "faucet_dripped", wallet: "Other111111111111111111111111111111111111111", tusd: "1", sol: "1" }]));
    expect(got).toEqual(["fix_carried", "claimed"]);
    expect(relay.replay("1:A:0")!.map((e) => e.id)).toEqual(["1:A:1", "2:B:0"]);
    expect(relay.replay("nope")).toBeNull();
    for (let i = 0; i < 600; i++) relay.push(stamp({ signature: `S${i}`, slot: 100 + i, ts: NOW }, [{ type: "fix_carried", gpu: "dH100", day: i, value: "1" }]));
    expect(relay.ring.length).toBe(500);
    expect(relay.replay("1:A:0")).toBeNull(); // fell out of the ring: client must resync
    expect(st.activity.some((a) => a.item.type === "claimed" && a.who.includes(OWNER))).toBe(true);
  });

  test("backfill: an unfetched program tx holds the cursor back until it is processed; one refresh per batch", async () => {
    const st = scenarioState();
    let gpa = 0;
    let serveA = false;
    const mk = (sig: string, slot: number) => ({ slot, blockTime: NOW, transaction: { signatures: [sig], message: { accountKeys: [PROGRAM_ID], instructions: [] } }, meta: { err: null, logMessages: [] } });
    st.rpc = {
      getSignaturesForAddress: async (a: string) => (a === PROGRAM_ID ? [{ signature: "TXA", slot: 100, err: null }, { signature: "TXB", slot: 101, err: null }] : []),
      getTransaction: async (sig: string) => (sig === "TXA" ? (serveA ? mk("TXA", 100) : null) : mk(sig, 101)),
      getProgramAccounts: async () => {
        gpa += 1;
        throw new Error("offline");
      },
    } as unknown as NonNullable<typeof st.rpc>;
    const relay = new Relay(st, { wsUrl: null, webBase: VIEW.webBase });
    await relay.backfill();
    expect(st.processed.has("TXB")).toBe(true);
    expect(st.cursors[PROGRAM_ID]).toBeUndefined(); // B is processed, but A (older) is not yet
    expect(relay.txErrors).toBe(1);
    expect(gpa).toBe(1);
    serveA = true;
    await relay.backfill();
    expect(st.processed.has("TXA")).toBe(true);
    expect(st.cursors[PROGRAM_ID]).toBe("TXA");
    relay.stop();
  });

  test("latestFix reads the newest ring slot", () => {
    const st = scenarioState();
    expect(latestFix(st.gpuById.get("dH100")!)!.value).toBe(4_700_000n);
  });
});

describe("agent history survives the accounts closing", () => {
  test("approval requested then executed; allowance created then revoked", () => {
    const st = scenarioState();
    const logs = (...evs: Uint8Array[]) => [`Program ${PROGRAM_ID} invoke [1]`, ...evs.map((e) => `Program data: ${b64(e)}`), `Program ${PROGRAM_ID} success`];
    const A = (x: string) => x as Address;
    const NEWAP = "8VW7mk8k2rLSyp9ZsEREA1SncAQQxRHjUhhddHK2rP5K";
    const req = new Uint8Array(getApprovalRequestedEventEncoder().encode({ approval: A(NEWAP), allowance: A(ALLOWANCE), owner: A(OWNER), agent: A(AGENT), series: A(SERIES), side: 0, q: 2_000_000n, maxPrice: 4_800_000, daily: true, expiresTs: BigInt(NOW + 600) }));
    const pl1 = txPayloads(st, { signature: "R1", slot: 1, ts: NOW, events: parseProgramEvents(logs(req), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    expect(pl1[0]).toMatchObject({ type: "agent_approval_needed", approval: NEWAP, approveUrl: `https://embr.s0nderlabs.com/approve/${NEWAP}`, maxPrice: "4800000" });
    // the account is gone and nothing executed it: expired
    expect(V.approvalView(st, NEWAP, NOW)!.state).toBe("expired");
    const exe = new Uint8Array(getApprovalExecutedEventEncoder().encode({ approval: A(NEWAP), allowance: A(ALLOWANCE), owner: A(OWNER), series: A(SERIES), side: 0, q: 2_000_000n, spent: 9_200_000n, daily: true, position: A(POSITION) }));
    const pl2 = txPayloads(st, { signature: "R2", slot: 2, ts: NOW, events: parseProgramEvents(logs(exe), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    expect(pl2[0]).toMatchObject({ type: "approval_executed", cost: "9200000" });
    const ap = V.approvalView(st, NEWAP, NOW)!;
    expect(ap.state).toBe("executed");
    expect(ap.agent).toBe(AGENT);
    expect(ap.maxPrice).toBe("4800000");

    const NEWAL = "G5FTSGGzjiFeTRd7rSZ4paWs6B94Kx3J5p5dyMuVtLvZ";
    const cr = new Uint8Array(getAllowanceCreatedEventEncoder().encode({ allowance: A(NEWAL), owner: A(OWNER), agent: A(AGENT), budget: 20_000_000n, capPerTrade: 5_000_000n, tradesPerDay: 2, endTs: BigInt(NOW + 86400) }));
    const rv = new Uint8Array(getAllowanceRevokedEventEncoder().encode({ allowance: A(NEWAL), owner: A(OWNER), agent: A(AGENT), refund: 20_000_000n }));
    txPayloads(st, { signature: "R3", slot: 3, ts: NOW, events: parseProgramEvents(logs(cr), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    const pl4 = txPayloads(st, { signature: "R4", slot: 4, ts: NOW, events: parseProgramEvents(logs(rv), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    expect(pl4[0]).toMatchObject({ type: "allowance_revoked", refunded: "20000000" });
    const rev = V.allowancesOf(st, VIEW, OWNER, NOW).find((a) => a.address === NEWAL)!;
    expect(rev).toMatchObject({ state: "revoked", revoked: true, budget: "20000000", capPerTrade: "5000000", tradesPerDay: 2 });
  });

  test("a request whose agent was disconnected reads rejected, before and after it is closed", () => {
    const st = scenarioState();
    const A = (x: string) => x as Address;
    const logs = (...evs: Uint8Array[]) => [`Program ${PROGRAM_ID} invoke [1]`, ...evs.map((e) => `Program data: ${b64(e)}`), `Program ${PROGRAM_ID} success`];
    // the Approval account still exists, but its pocket is gone (revoked) and kept in history
    const pocket = st.snap.allowances.find((x) => x.address === ALLOWANCE)!;
    st.snap.allowances = st.snap.allowances.filter((x) => x.address !== ALLOWANCE);
    const rv = new Uint8Array(getAllowanceRevokedEventEncoder().encode({ allowance: A(ALLOWANCE), owner: A(pocket.owner), agent: A(pocket.agent), refund: 0n }));
    txPayloads(st, { signature: "RV", slot: 9, ts: NOW, events: parseProgramEvents(logs(rv), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    const ap = V.approvalView(st, APPROVAL, NOW)!;
    expect(ap).toMatchObject({ state: "rejected", owner: OWNER, agent: AGENT, reason: "The agent was disconnected, so this request cannot go ahead." });
    expect(ap.preview.cost).toBe("0"); // no book walk for a request that can never run
    // a request the relay saw pending, then the disconnect: still rejected once close_approval removes it
    const NEWAP = "8VW7mk8k2rLSyp9ZsEREA1SncAQQxRHjUhhddHK2rP5K";
    const req = new Uint8Array(getApprovalRequestedEventEncoder().encode({ approval: A(NEWAP), allowance: A(ALLOWANCE), owner: A(OWNER), agent: A(AGENT), series: A(SERIES), side: 0, q: 2_000_000n, maxPrice: 4_800_000, daily: true, expiresTs: BigInt(NOW + 600) }));
    txPayloads(st, { signature: "RQ", slot: 10, ts: NOW, events: parseProgramEvents(logs(req), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    txPayloads(st, { signature: "RV2", slot: 11, ts: NOW, events: parseProgramEvents(logs(rv), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    expect(V.approvalView(st, NEWAP, NOW + 700)!.state).toBe("rejected");
    // a pocket made again for the same agent reopens a request that has not run out
    const cr = new Uint8Array(getAllowanceCreatedEventEncoder().encode({ allowance: A(ALLOWANCE), owner: A(OWNER), agent: A(AGENT), budget: 20_000_000n, capPerTrade: 5_000_000n, tradesPerDay: 2, endTs: BigInt(NOW + 86400) }));
    txPayloads(st, { signature: "RC", slot: 12, ts: NOW + 10, events: parseProgramEvents(logs(cr), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    expect(V.approvalView(st, NEWAP, NOW + 20)!.state).toBe("expired"); // account gone + reopened = no longer rejected
    // a request that had already run out when the agent was disconnected reads expired, not rejected
    const OLDAP = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    const old = new Uint8Array(getApprovalRequestedEventEncoder().encode({ approval: A(OLDAP), allowance: A(ALLOWANCE), owner: A(OWNER), agent: A(AGENT), series: A(SERIES), side: 0, q: 1_000_000n, maxPrice: 4_800_000, daily: true, expiresTs: BigInt(NOW - 10) }));
    txPayloads(st, { signature: "RO", slot: 13, ts: NOW - 600, events: parseProgramEvents(logs(old), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    txPayloads(st, { signature: "RV3", slot: 14, ts: NOW, events: parseProgramEvents(logs(rv), PROGRAM_ID), fills: [] }, { webBase: VIEW.webBase });
    expect(V.approvalView(st, OLDAP, NOW)!.state).toBe("expired");
  });
});
