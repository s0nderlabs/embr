// Tool logic against recorded devnet accounts and API answers (fixtures/devnet.json, recorded
// Dec 5 2026 after a real create_allowance + request_approval on devnet).
import { describe, expect, test } from "bun:test";
import { EmbrTxError } from "@embr/client/src/decode";
import { approvalPda, allowancePda, positionPda } from "@embr/client/src/pda";
import { generateKeyPairSigner } from "@solana/kit";
import { buildAgentTrade, buildRequestApproval } from "../src/executor";
import { centsDown, centsUp, dollars, getMarkets, getPrice, gpuHours, historySummary, listPositions, myPocket, parseMicro, trade, type ExecApproval, type ExecTrade } from "../src/tools";
import { CapturingExecutor, ctxOf, FX, fakeRpc } from "./helpers";

const SERIES = FX.series;
const ALLOWANCE = allowancePda(FX.owner, FX.agent).address;

describe("units", () => {
  test("dollars / gpuHours / parseMicro are exact", () => {
    expect(dollars(3_880_000n)).toBe("3.88");
    expect(dollars("3874838")).toBe("3.874838");
    expect(dollars(-1_631_613n)).toBe("-1.631613");
    expect(dollars(0)).toBe("0.00");
    // bounds to the cent: the worst case rounds down, the best case rounds up, both stay bounds
    expect(centsDown(-9_143_334n)).toBe("-9.15");
    expect(centsDown(-9_140_000n)).toBe("-9.14");
    expect(centsDown(16_348_333n)).toBe("16.34");
    expect(centsUp(16_348_333n)).toBe("16.35");
    expect(centsUp(49_040_000n)).toBe("49.04");
    expect(centsUp(-9_143_334n)).toBe("-9.14");
    expect(centsDown(0)).toBe("0.00");
    expect(centsUp(0)).toBe("0.00");
    expect(gpuHours(100_000n)).toBe("0.1");
    expect(gpuHours(20_000_000n)).toBe("20");
    expect(parseMicro("0.1")).toBe(100_000n);
    expect(parseMicro(2)).toBe(2_000_000n);
    expect(parseMicro("$4.25")).toBe(4_250_000n);
    expect(parseMicro("1.0000001")).toBeNull();
    expect(parseMicro("-1")).toBeNull();
    expect(parseMicro("1e3")).toBeNull();
  });
});

describe("get_price", () => {
  test("dH100: today's posted fix and a history summary", async () => {
    const r = (await getPrice(ctxOf(), "dH100")) as any;
    const today = FX.api["GET /v1/index/dH100/today"]!.body as any;
    expect(r.ok).toBe(true);
    expect(r.today.price_micro).toBe(today.value);
    expect(r.today.price_usd).toBe(dollars(today.value));
    expect(r.today.signature).toBe(today.signature);
    expect(r.today.evidence_url).toBe(today.evidenceUrl);
    expect(["Chainlink CRE workflow", "embr standby keeper"]).toContain(r.today.writer);
    expect(r.history.last_usd).toBe(dollars(today.value));
    expect(r.caution).toContain("do not predict");
  });
  test("H100 before its first fix: today is null, history labelled seeded", async () => {
    const r = (await getPrice(ctxOf(), "H100")) as any;
    expect(r.ok).toBe(true);
    expect(r.today).toBeNull();
    expect(r.note).toContain("No daily price has been posted");
    expect(r.history.seeded_days).toBe(r.history.days);
  });
  test("API down: an honest error, no invented price", async () => {
    const ctx = ctxOf({ apiOver: { "GET /v1/index/B200/today": { status: 503, body: { error: "Internal" } }, "GET /v1/index/B200/history": { status: 503, body: { error: "Internal" } } } });
    const r = (await getPrice(ctx, "B200")) as any;
    expect(r.ok).toBe(false);
  });
  test("history summary math", () => {
    const pts = [3_820_000, 3_830_000, 3_850_000].map((v, i) => ({ day: 100 + i, date: `d${i}`, value: String(v), status: "full" as const, seeded: false }));
    const h = historySummary(pts)!;
    expect(h.first_usd).toBe("3.82");
    expect(h.change_usd).toBe("0.03");
    expect(h.change_pct).toBe("0.78");
    expect(h.mean_usd).toBe("3.833333");
  });
});

describe("get_markets", () => {
  test("dH100: the live October demo month with book tops and 1 GPU-hour previews", async () => {
    const r = (await getMarkets(ctxOf(), "dH100")) as any;
    expect(r.ok).toBe(true);
    const m = r.markets.find((x: any) => x.series === SERIES);
    expect(m.tradable).toBe(true);
    const book = FX.api[`GET /v1/book/${SERIES}?side=long`]!.body as any;
    expect(m.book.long.best_ask_usd).toBe(dollars(book.asks[0].price));
    const pv = FX.api[`POST /v1/preview {"kind":"trade","series":"${SERIES}","side":"long","action":"buy","q":"1000000","daily":true}`]!.body as any;
    expect(m.buy_1_gpu_hour_daily.long.cost_usd).toBe(dollars(pv.cost));
    expect(m.buy_1_gpu_hour_daily.long.worst_case_usd).toBe(centsDown(pv.worstCase));
    expect(r.explain.risk).toContain("no liquidations");
  });
  test("H100: nothing listed yet says so", async () => {
    const r = (await getMarkets(ctxOf(), "H100")) as any;
    expect(r.markets).toEqual([]);
    expect(r.note).toContain("No open month");
  });
});

describe("my_pocket", () => {
  test("reads the recorded allowance from the chain", async () => {
    const r = (await myPocket(ctxOf())) as any;
    expect(r.ok).toBe(true);
    expect(r.pocket.address).toBe(ALLOWANCE);
    expect(r.pocket.budget_usd).toBe("20.00");
    expect(r.pocket.cap_per_trade_usd).toBe("5.00");
    expect(r.pocket.trades_per_day).toBe(2);
    expect(r.pocket.state).toBe("active");
    expect(r.pending_approvals.map((p: any) => p.id)).toContain(FX.approval);
    expect(r.pending_approvals[0].approve_url).toBe(`https://embr.s0nderlabs.com/approve/${FX.approval}`);
  });
  test("another agent of the same owner has no pocket", async () => {
    const other = (await generateKeyPairSigner()).address;
    const r = (await myPocket(ctxOf({ agent: other }))) as any;
    expect(r.pocket).toBeNull();
    expect(r.message).toContain("/agent");
  });
  test("ended pocket", async () => {
    const r = (await myPocket(ctxOf({ now: () => FX.now + 10 * 86_400 }))) as any;
    expect(r.pocket.state).toBe("ended");
  });
});

describe("list_positions", () => {
  test("owner positions and holdings", async () => {
    const r = (await listPositions(ctxOf())) as any;
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.open_positions)).toBe(true);
    expect(r.tusd_balance_usd).toBe(dollars((FX.api[`GET /v1/holdings?owner=${FX.owner}`]!.body as any).tusd));
  });
});

describe("trade", () => {
  test("within the caps: agent_trade with an agent-space nonce and a book limit", async () => {
    const ex = new CapturingExecutor();
    const r = (await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "0.1", daily: false })) as any;
    expect(r.ok).toBe(true);
    expect(r.executed).toBe(true);
    expect(r.signature).toBe("sig-1");
    const c = ex.calls[0] as ExecTrade;
    expect(c.kind).toBe("trade");
    expect(c.allowance).toBe(ALLOWANCE);
    expect(c.q).toBe(100_000n);
    expect(c.nonce >> 62n).toBe(2n);
    // limit = best ask walked + 1%, rounded up to the cent
    const ask = BigInt((FX.api[`GET /v1/book/${SERIES}?side=long`]!.body as any).asks[0].price);
    expect(c.maxPrice).toBe((((ask * 10_100n) / 10_000n + 9_999n) / 10_000n) * 10_000n);
    expect(r.delivered_to).toBe(FX.owner);
  });
  test("daily trade reports the owner's Position address", async () => {
    const ex = new CapturingExecutor();
    const r = (await trade(ctxOf({ executor: ex }), { series: SERIES, side: "short", q: 0.5, max_price: "4.50", daily: true })) as any;
    const c = ex.calls[0] as ExecTrade;
    expect(c.maxPrice).toBe(4_500_000n);
    expect(r.position).toBe(positionPda(SERIES, FX.owner, c.nonce).address);
  });
  test("above the cap: request_approval with an approval-space nonce and the approve link", async () => {
    const ex = new CapturingExecutor();
    const r = (await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "2", daily: false })) as any;
    expect(r.ok).toBe(true);
    expect(r.executed).toBe(false);
    expect(r.needs_approval).toBe(true);
    expect(r.reason_code).toBe("CapExceeded");
    const c = ex.calls[0] as ExecApproval;
    expect(c.kind).toBe("approval");
    expect(c.nonce >> 62n).toBe(3n);
    expect(r.approval_id).toBe(approvalPda(ALLOWANCE, c.nonce).address);
    expect(r.approve_url).toBe(`https://embr.s0nderlabs.com/approve/${r.approval_id}`);
    expect(c.expiresTs).toBe(FX.now + 86_400);
  });
  test("above the escrow: refused, nothing sent", async () => {
    const ex = new CapturingExecutor();
    const r = (await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "10", daily: false })) as any;
    expect(r.ok).toBe(false);
    expect(r.error).toBe("EscrowShort");
    expect(ex.calls.length).toBe(0);
  });
  test("ended pocket: refused, nothing sent", async () => {
    const ex = new CapturingExecutor();
    const r = (await trade(ctxOf({ executor: ex, now: () => FX.now + 10 * 86_400 }), { series: SERIES, side: "long", q: "0.1", daily: false })) as any;
    expect(r.error).toBe("AllowanceExpired");
    expect(ex.calls.length).toBe(0);
  });
  test("limit under the book: refused before sending", async () => {
    const ex = new CapturingExecutor();
    const r = (await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "0.1", max_price: "3.00", daily: false })) as any;
    expect(r.ok).toBe(false);
    expect(ex.calls.length).toBe(0);
    expect(r.message).toContain("cannot fill");
  });
  test("bad inputs", async () => {
    const ex = new CapturingExecutor();
    const ctx = ctxOf({ executor: ex });
    expect(((await trade(ctx, { series: SERIES, side: "long", q: "0.005", daily: false })) as any).error).toBe("NotTradeLot");
    expect(((await trade(ctx, { series: SERIES, side: "long", q: "0.1", max_price: "3.955", daily: false })) as any).error).toBe("ValueOffTick");
    expect(((await trade(ctx, { series: "nope", side: "long", q: "1", daily: false })) as any).error).toBe("BadRequest");
    expect(((await trade(ctx, { series: SERIES, side: "long", q: "abc", daily: false })) as any).error).toBe("BadRequest");
    expect(ex.calls.length).toBe(0);
  });
  test("bad amounts get their own error before any RPC (no max_price)", async () => {
    let rpcCalls = 0;
    const base = ctxOf({ executor: new CapturingExecutor() });
    const rpc = new Proxy(base.rpc as object, { get: (t, k) => (rpcCalls++, Reflect.get(t, k)) }) as typeof base.rpc;
    const ctx = { ...base, rpc };
    expect(((await trade(ctx, { series: SERIES, side: "long", q: "0", daily: false })) as any).error).toBe("ZeroAmount");
    expect(((await trade(ctx, { series: SERIES, side: "long", q: "2000000", daily: false })) as any).error).toBe("AmountTooLarge");
    expect(rpcCalls).toBe(0);
  });
  test("no pocket: refused", async () => {
    const other = (await generateKeyPairSigner()).address;
    const r = (await trade(ctxOf({ agent: other, executor: new CapturingExecutor() }), { series: SERIES, side: "long", q: "0.1", daily: false })) as any;
    expect(r.error).toBe("NoPocket");
  });
  test("read-only server refuses trades", async () => {
    const r = (await trade(ctxOf(), { series: SERIES, side: "long", q: "0.1", daily: false })) as any;
    expect(r.error).toBe("NotLive");
  });
  test("chain error surfaces typed and honest (NotImplemented before the upgrade)", async () => {
    const ex = new CapturingExecutor(new EmbrTxError("NotImplemented", "custom 6047"));
    const r = (await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "0.1", daily: false })) as any;
    expect(r.ok).toBe(false);
    expect(r.error).toBe("NotImplemented");
    expect(r.message).toContain("nothing was spent");
  });
});

describe("instruction builders (recorded accounts)", () => {
  test("agent_trade: owner delivery, agent + gas signers, owner Position PDA", async () => {
    const ex = new CapturingExecutor();
    await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "0.1", daily: true });
    const x = ex.calls[0] as ExecTrade;
    const gas = await generateKeyPairSigner();
    const agent = await generateKeyPairSigner();
    const ixs = await buildAgentTrade(fakeRpc(), gas, agent, { ...x, agent: agent.address });
    expect(ixs.length).toBe(3);
    const at = ixs[2]!;
    const keys = at.accounts!.map((a) => a.address);
    expect(String(keys[0])).toBe(agent.address);
    expect(String(keys[1])).toBe(gas.address);
    expect(String(keys[2])).toBe(ALLOWANCE);
    expect(String(keys[3])).toBe(FX.owner);
    expect(keys.map(String)).toContain(positionPda(SERIES, FX.owner, x.nonce).address);
    expect(keys.map(String)).toContain("13qDMcm37Ai5NCKh4rYeWVr8ZV7QASPCdU2F8Zd3yA6r"); // the Long market
  });
  test("request_approval: Approval PDA from allowance + nonce", async () => {
    const ex = new CapturingExecutor();
    await trade(ctxOf({ executor: ex }), { series: SERIES, side: "long", q: "2", daily: false });
    const x = ex.calls[0] as ExecApproval;
    const gas = await generateKeyPairSigner();
    const agent = await generateKeyPairSigner();
    const [ix] = await buildRequestApproval(gas, agent, x);
    const keys = ix!.accounts!.map((a) => a.address);
    expect(String(keys[0])).toBe(agent.address);
    expect(String(keys[1])).toBe(gas.address);
    expect(String(keys[2])).toBe(ALLOWANCE);
    expect(String(keys[3])).toBe(SERIES);
    expect(keys[4]).toBe(approvalPda(ALLOWANCE, x.nonce).address);
  });
});
