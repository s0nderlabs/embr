// Actions against a scripted RPC that serves real-shaped accounts: Config / Series / Position /
// Intent / Allowance / Approval encoded with the Codama encoders, and the REAL Dec 5 devnet
// Phoenix market bytes (asks: 6 Long @ $4.60) as the series' Long market.
import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { decodeMarket, decodeMarketHeader, PHOENIX_LOG_AUTHORITY } from "@embr/phoenix";
import { address, generateKeyPairSigner, getBase64Decoder, type Address, type KeyPairSigner } from "@solana/kit";
import {
  approveAgentTradeInstructions,
  buyLong,
  cancelIntentInstructions,
  collect,
  collectInstructions,
  createAgentAllowanceInstructions,
  createIntentInstructions,
  exitPositionInstructions,
  limitFromBook,
  lockCost,
  lockCostInstructions,
  lockIncomeInstructions,
  mintPairInstructions,
  revokeAgentAllowanceInstructions,
  sellInstructions,
  setPayoutInstructions,
  settleTokensInstructions,
  streamOutInstructions,
  updateAgentAllowance,
  updateAgentAllowanceInstructions,
} from "../src/actions";
import { createApi } from "../src/api";
import { PHOENIX_PROGRAM_ID, PROGRAM_ID } from "../src/constants";
import { EmbrTxError } from "../src/decode";
import {
  CLAIM_MANY_DISCRIMINATOR,
  SETTLE_DISCRIMINATOR,
  STREAM_OUT_DISCRIMINATOR,
  SYNC_DISCRIMINATOR,
  UNSTREAM_DISCRIMINATOR,
  getAgentAllowanceEncoder,
  getApprovalEncoder,
  getConfigEncoder,
  getCreateIntentInstructionDataDecoder,
  getIntentEncoder,
  getPositionEncoder,
  getSeriesEncoder,
  getStreamOutInstructionDataDecoder,
  getSyncInstructionDataDecoder,
  getUpdateAllowanceInstructionDataDecoder,
} from "../src/generated";
import { allowancePda, approvalPda, ata, configPda, gpuIndexPda, intentPda, positionPda, seriesPda, vaultPda, DEFAULT_PUBKEY } from "../src/pda";
import { buildMessage, messageSize } from "../src/tx";

const PHX = join(import.meta.dir, "..", "..", "phoenix", "test", "fixtures");
const MARKET_BYTES = new Uint8Array(gunzipSync(readFileSync(join(PHX, "market-EaRhx-devnet.bin.gz"))));
const MARKET = address("EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V");
const HDR = decodeMarketHeader(MARKET_BYTES);
const USD = address(HDR.quoteMint);
const LONG = address(HDR.baseMint);
const SHORT = address("4AggcagNCBLGG1uuNaf85U89APuUD3KMXUL9ok4WfYg6");
const GPU = gpuIndexPda("dH100").address;
const SERIES = seriesPda(GPU, 24_323).address;
const OTHER = address("GxKxH7dd252ksDCC6Aw7DUFjmqPdu67jTykKMz36dWWC");
const reserved = new Uint8Array(64);

let owner: KeyPairSigner;
let agent: KeyPairSigner;
let accounts: Map<string, { owner: string; data: Uint8Array }>;

const b64 = (d: Uint8Array) => getBase64Decoder().decode(d);
function fakeRpc() {
  const info = (a: string) => {
    const x = accounts.get(a);
    return x ? { data: [b64(x.data), "base64"], owner: x.owner, lamports: 1_000_000n, executable: false, space: BigInt(x.data.length), rentEpoch: 0n } : null;
  };
  const r = <T>(v: T) => ({ send: async () => v });
  return {
    getAccountInfo: (a: string) => r({ context: { slot: 1n }, value: info(a) }),
    getMultipleAccounts: (as: string[]) => r({ context: { slot: 1n }, value: as.map(info) }),
  } as never;
}

function series(longMarket: string, shortMarket: string = DEFAULT_PUBKEY) {
  return Uint8Array.from(
    getSeriesEncoder().encode({
      gpuIndex: GPU, longMint: LONG, shortMint: SHORT, vault: vaultPda(SERIES).address, longMarket: address(longMarket), shortMarket: address(shortMarket),
      month: 24_323, startDay: 20_788, n: 31, startTs: 1_796_626_500n, daySecs: 600, floor: 2_250_000, cap: 9_200_000, x0: 4_590_000,
      bandGrade: 2, methodHash: new Uint8Array(32), k: 12, s: 55_030_000n, lastX: 4_590_000, ledger: 0n, nextPositionId: 4n,
      longInPositions: 0n, shortInPositions: 0n, bump: 253, vaultBump: 252, execLongTokBump: 251, execShortTokBump: 250, reserved,
    }),
  );
}

beforeAll(async () => {
  owner = await generateKeyPairSigner();
  agent = await generateKeyPairSigner();
  accounts = new Map();
  const put = (a: string, data: Uint8Array, prog = PROGRAM_ID) => accounts.set(a, { owner: prog, data });
  put(configPda().address, Uint8Array.from(getConfigEncoder().encode({
    admin: OTHER, usdMint: USD, faucetOperators: [OTHER, OTHER], creForwarder: OTHER, creTransmitter: OTHER,
    creWorkflowOwner: new Uint8Array(20), creWorkflowName: new Uint8Array(10), dripAmount: 0n, dripLamports: 0n, dripPeriodSecs: 1,
    faucetCapTotal: 0n, faucetDripped: 0n, phoenixProgram: address(PHOENIX_PROGRAM_ID), bump: 255, reserved,
  })));
  put(SERIES, series(MARKET));
  put(MARKET, MARKET_BYTES, PHOENIX_PROGRAM_ID);
  const pos = (o: string, nonce: bigint, closed = false, payee = o) =>
    Uint8Array.from(getPositionEncoder().encode({
      series: SERIES, owner: address(o), payee: address(payee), rentPayer: address(o), id: 1n, nonce, side: 0, daily: true, closed,
      openedK: 3, q: 2_005_000n, paid: 3_154_193n, bump: 251, reserved,
    }));
  put(positionPda(SERIES, owner.address, 1n).address, pos(owner.address, 1n));
  put(positionPda(SERIES, owner.address, 2n).address, pos(owner.address, 2n, false, OTHER));
  put(positionPda(SERIES, owner.address, 3n).address, pos(owner.address, 3n, true));
  put(positionPda(SERIES, OTHER, 1n).address, pos(OTHER, 1n));
  const intent = (o: string, nonce: bigint) =>
    Uint8Array.from(getIntentEncoder().encode({
      owner: address(o), series: SERIES, rentPayer: OTHER, nonce, positionNonce: 5n, side: 0, q: 2_000_000n, triggerKind: 1, triggerValue: 4_400_000,
      maxPrice: 4_650_000, daily: true, expiry: 1_900_000_000n, createdDay: 20_800, escrow: 9_300_000n, bump: 250, reserved,
    }));
  put(intentPda(owner.address, 7n).address, intent(owner.address, 7n));
  put(intentPda(OTHER, 7n).address, intent(OTHER, 7n));
  const al = allowancePda(owner.address, agent.address).address;
  put(al, Uint8Array.from(getAgentAllowanceEncoder().encode({
    owner: owner.address, agent: agent.address, rentPayer: owner.address, budget: 100_000_000n, spent: 0n, escrow: 100_000_000n,
    capPerTrade: 20_000_000n, tradesPerDay: 3, tradesToday: 0, dayStartTs: 0n, endTs: 1_900_000_000n, createdTs: 1n, bump: 249, reserved,
  })));
  put(approvalPda(al, 11n).address, Uint8Array.from(getApprovalEncoder().encode({
    allowance: al, series: SERIES, rentPayer: agent.address, nonce: 11n, side: 0, q: 4_000_000n, maxPrice: 4_650_000, daily: true, expiresTs: 1_900_000_000n, bump: 248, reserved,
  })));
});

const ctx = () => ({ rpc: fakeRpc(), signer: owner });
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const disc = (d: ArrayLike<number>) => Array.from(d).slice(0, 8);
const BH = { blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", lastValidBlockHeight: 1n };

describe("lockCost (Phoenix buy + stream_out in one transaction)", () => {
  test("instruction order, swap bytes, stream_out accounts and size", async () => {
    const { instructions: ixs, created } = await lockCostInstructions(ctx(), { series: SERIES, q: 4_000_000n, nonce: 99n });
    expect(ixs.map((i) => i.programAddress)).toEqual([ATA_PROGRAM, ATA_PROGRAM, PHOENIX_PROGRAM_ID, PROGRAM_ID].map((x) => address(x)));
    // ATAs: Long and tUSD of the owner.
    expect(ixs[0]!.accounts![1]!.address).toBe(ata(owner.address, LONG));
    expect(ixs[1]!.accounts![1]!.address).toBe(ata(owner.address, USD));
    // Swap: IOC bid, limit = $4.60 + 1% = $4.646 -> 464 ticks (rounded down), 400 lots, full fill.
    const d = ixs[2]!.data!;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    expect([d[0], d[1], d[2], d[3]]).toEqual([0, 2, 0, 1]);
    expect(dv.getBigUint64(4, true)).toBe(464n);
    expect(dv.getBigUint64(12, true)).toBe(400n);
    expect(dv.getBigUint64(28, true)).toBe(400n);
    const sw = ixs[2]!.accounts!;
    expect(sw[2]!.address).toBe(MARKET);
    expect(sw[1]!.address).toBe(address(PHOENIX_LOG_AUTHORITY));
    expect(sw[3]!.address).toBe(owner.address);
    expect((sw[3] as { signer?: unknown }).signer).toBe(owner);
    expect([sw[4]!.address, sw[5]!.address]).toEqual([ata(owner.address, LONG), ata(owner.address, USD)]);
    expect([sw[6]!.address, sw[7]!.address]).toEqual([address(HDR.baseVault), address(HDR.quoteVault)]);
    // stream_out: Long side, q, payee = owner, nonce 99, Position PDA created.
    const so = ixs[3]!;
    expect(disc(so.data!)).toEqual([...STREAM_OUT_DISCRIMINATOR]);
    const args = getStreamOutInstructionDataDecoder().decode(so.data!);
    expect([args.side, args.q, args.payee, args.nonce]).toEqual([0, 4_000_000n, owner.address, 99n]);
    expect(created).toBe(positionPda(SERIES, owner.address, 99n).address);
    const names = so.accounts!.map((a) => a.address);
    expect(names).toEqual([
      owner.address, owner.address, GPU, SERIES, LONG, ata(owner.address, LONG), created!, vaultPda(SERIES).address, ata(owner.address, USD),
      address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), address("11111111111111111111111111111111"),
    ]);
    // The whole lock fits one v0 transaction with room to spare.
    const size = messageSize(buildMessage(owner, ixs, BH));
    expect(size).toBeLessThan(1232);
    console.log(`lockCost transaction: ${size} bytes, ${ixs.length + 1} instructions`);
  });

  test("explicit max price, payee elsewhere adds the payee's tUSD ATA", async () => {
    const { instructions: ixs } = await lockCostInstructions(ctx(), { series: SERIES, q: 1_000_000n, maxPrice: 4_650_000n, payee: OTHER });
    expect(new DataView(ixs[2]!.data!.buffer, ixs[2]!.data!.byteOffset).getBigUint64(4, true)).toBe(465n);
    expect(ixs[3]!.accounts![1]!.address).toBe(ata(OTHER, USD));
    expect(getStreamOutInstructionDataDecoder().decode(ixs[4]!.data!).payee).toBe(OTHER);
  });

  test("typed refusals before anything is signed", async () => {
    const code = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as EmbrTxError).code;
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: 7_000_000n }))).toBe("NotEnoughLiquidity");
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: 4_005_000n }))).toBe("NotTradeLot");
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: 0n }))).toBe("ZeroAmount");
    // Same checks as math.ts: MAX_Q, and strict integer parsing (no "", hex or fractions).
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: 2_000_000_000_000n }))).toBe("AmountTooLarge");
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: "" }))).toBe("BadParams");
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: "0x10" }))).toBe("BadParams");
    expect(await code(lockCostInstructions(ctx(), { series: SERIES, q: 1.5 }))).toBe("BadParams");
    expect(await code(mintPairInstructions(ctx(), { series: SERIES, q: 2_000_000_000_000n }))).toBe("AmountTooLarge");
    expect(await code(lockIncomeInstructions(ctx(), { series: SERIES, q: 1_000_000n }))).toBe("BadMarket");
    expect(await code(lockCostInstructions({ rpc: (() => ({ getMultipleAccounts: () => ({ send: async () => ({ value: [null] }) }) }))() as never, signer: owner }, { series: SERIES, q: 1_000_000n }))).toBe("BadAccount");
  });

  test("limitFromBook: buy rounds the slippage down, sell up", () => {
    const book = { asks: [{ price: 4_600_000n, size: 6_000_000n }], bids: [{ price: 4_500_000n, size: 6_000_000n }] } as never;
    expect(limitFromBook({ book, header: HDR }, "buy", 1_000_000n, 100)).toBe(4_646_000n);
    expect(limitFromBook({ book, header: HDR }, "sell", 1_000_000n, 100)).toBe(4_455_000n);
  });

  test("mock mode posts the action to /v1/mock/action and returns its signature", async () => {
    let body: unknown;
    const api = createApi({
      baseUrl: "http://mock",
      fetch: (async (_u: string, init: RequestInit) => {
        body = JSON.parse(String(init.body));
        return Response.json({ ok: true, signature: "fakeSig", created: "fakePos", events: ["bought"] });
      }) as never,
    });
    const r = await lockCost({ rpc: fakeRpc(), signer: owner, mock: { api } }, { series: SERIES, q: 4_000_000n, maxPrice: 4_650_000n });
    expect(r).toEqual({ signature: "fakeSig", venue: "phoenix", created: "fakePos" });
    expect(body).toEqual({ type: "lockCost", owner: owner.address, series: SERIES, q: "4000000", maxPrice: "4650000" });
  });
});

describe("mock mode mirrors the chain", () => {
  function mockApi(handler: (path: string, body: unknown) => unknown) {
    const calls: { path: string; body: unknown }[] = [];
    const api = createApi({
      baseUrl: "http://mock",
      fetch: (async (u: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        const path = new URL(u).pathname;
        calls.push({ path, body });
        const r = handler(path, body);
        return Response.json(r, { status: (r as { ok?: boolean }).ok === false ? 400 : 200 });
      }) as never,
    });
    return { api, calls };
  }

  test("collect claims every position given (closed ones skipped), not just the first", async () => {
    const { api, calls } = mockApi((_p, b) =>
      (b as { position: string }).position === "B" ? { ok: false, error: "PositionClosed" } : { ok: true, signature: `sig-${(b as { position: string }).position}`, events: [] },
    );
    const r = await collect({ rpc: fakeRpc(), signer: owner, mock: { api } }, { positions: ["A", "B", "C"], position: "A" });
    expect(calls.map((c) => (c.body as { position: string }).position)).toEqual(["A", "B", "C"]);
    expect(r.signature).toBe("sig-C");
    const none = mockApi(() => ({ ok: false, error: "PositionClosed" }));
    await expect(collect({ rpc: fakeRpc(), signer: owner, mock: { api: none.api } }, { positions: ["B"] })).rejects.toMatchObject({ code: "PositionClosed" });
    await expect(collect({ rpc: fakeRpc(), signer: owner, mock: { api: none.api } }, { positions: [] })).rejects.toMatchObject({ code: "BadParams" });
  });

  test("updateAgentAllowance: addBudget is a delta, the mock gets the new total", async () => {
    const al = allowancePda(owner.address, agent.address).address;
    const { api, calls } = mockApi((path) =>
      path === "/v1/agent/allowances" ? [{ address: al, budget: "100000000" }] : { ok: true, signature: "s", events: [] },
    );
    const mctx = { rpc: fakeRpc(), signer: owner, mock: { api } };
    await updateAgentAllowance(mctx, { agent: agent.address, addBudget: 50_000_000n, tradesPerDay: 5 });
    expect(calls.at(-1)!.body).toEqual({ type: "updateAgentAllowance", owner: owner.address, allowance: al, budget: "150000000", tradesPerDay: 5 });
    // No budget change: no lookup, no budget field.
    const before = calls.length;
    await updateAgentAllowance(mctx, { agent: agent.address, capPerTrade: 1n });
    expect(calls.length).toBe(before + 1);
    expect(calls.at(-1)!.body).toEqual({ type: "updateAgentAllowance", owner: owner.address, allowance: al, capPerTrade: "1" });
  });

  test("mock amounts are parsed strictly too", async () => {
    const { api } = mockApi(() => ({ ok: true, signature: "s", events: [] }));
    await expect(buyLong({ rpc: fakeRpc(), signer: owner, mock: { api } }, { series: SERIES, q: "0x10" })).rejects.toMatchObject({ code: "BadParams" });
  });
});

describe("other actions", () => {
  test("sell: tUSD ATA then an IOC ask with the limit rounded up", async () => {
    const { instructions: ixs } = await sellInstructions(ctx(), "long", { series: SERIES, q: 1_000_000n, minPrice: 4_455_000n });
    expect(ixs.length).toBe(2);
    const d = ixs[1]!.data!;
    expect(d[2]).toBe(1); // Ask
    expect(new DataView(d.buffer, d.byteOffset).getBigUint64(4, true)).toBe(446n);
  });

  test("exitPosition: unstream (rent back to the payer) then sell the whole lots only", async () => {
    const p = positionPda(SERIES, owner.address, 1n).address;
    const { instructions: ixs } = await exitPositionInstructions(ctx(), { position: p, minPrice: 4_000_000n });
    expect(ixs.length).toBe(4);
    expect(disc(ixs[2]!.data!)).toEqual([...UNSTREAM_DISCRIMINATOR]);
    const acc = ixs[2]!.accounts!.map((a) => a.address);
    expect(acc[3]).toBe(p);
    expect(acc[4]).toBe(owner.address); // rent_payer = position.rent_payer
    // q = 2_005_000 -> sells 2_000_000 (200 lots); 5_000 dust stays as tokens.
    expect(new DataView(ixs[3]!.data!.buffer, ixs[3]!.data!.byteOffset).getBigUint64(12, true)).toBe(200n);
    const code = async (x: Promise<unknown>) => ((await x.catch((e) => e)) as EmbrTxError).code;
    expect(await code(exitPositionInstructions(ctx(), { position: positionPda(SERIES, OTHER, 1n).address }))).toBe("NotOwner");
    expect(await code(exitPositionInstructions(ctx(), { position: positionPda(SERIES, owner.address, 3n).address }))).toBe("PositionClosed");
  });

  test("collect: one position -> claim; several -> claim_many with (position, payee ATA) pairs", async () => {
    const one = await collectInstructions(ctx(), { position: positionPda(SERIES, owner.address, 1n).address });
    expect(one.instructions.length).toBe(2);
    const many = await collectInstructions(ctx(), {
      positions: [1n, 2n, 3n].map((n) => positionPda(SERIES, owner.address, n).address),
    });
    // Two payee ATAs (owner, OTHER), then claim_many; the closed one is skipped.
    expect(many.instructions.length).toBe(3);
    const cm = many.instructions[2]!;
    expect(disc(cm.data!)).toEqual([...CLAIM_MANY_DISCRIMINATOR]);
    const tail = cm.accounts!.slice(4).map((a) => [a.address, a.role]);
    expect(tail).toEqual([
      [positionPda(SERIES, owner.address, 1n).address, 1],
      [ata(owner.address, USD), 1],
      [positionPda(SERIES, owner.address, 2n).address, 1],
      [ata(OTHER, USD), 1],
    ]);
  });

  test("streamOut, setPayout, mintPair, settleTokens build with the right accounts", async () => {
    const so = await streamOutInstructions(ctx(), { series: SERIES, side: "short", q: 100n, nonce: 4n });
    expect(so.created).toBe(positionPda(SERIES, owner.address, 4n).address);
    expect(so.instructions[1]!.accounts![4]!.address).toBe(SHORT);
    const sp = await setPayoutInstructions(ctx(), { position: positionPda(SERIES, owner.address, 1n).address, payee: OTHER });
    expect(sp.instructions[0]!.accounts![1]!.address).toBe(ata(OTHER, USD));
    const mp = await mintPairInstructions(ctx(), { series: SERIES, q: 1_000_000n });
    expect(mp.instructions.length).toBe(4);
    expect(mp.instructions[3]!.accounts!.map((a) => a.address).slice(5, 8)).toEqual([ata(owner.address, USD), ata(owner.address, LONG), ata(owner.address, SHORT)]);
    const st = await settleTokensInstructions(ctx(), { series: SERIES, side: "long", q: 1_000_000n });
    // ATA, then sync every answerable day (the chain may still hold k < N), then settle.
    expect(st.instructions.length).toBe(3);
    const sy = st.instructions[1]!;
    expect(disc(sy.data!)).toEqual([...SYNC_DISCRIMINATOR]);
    expect(sy.accounts!.map((a) => [a.address, a.role])).toEqual([[GPU, 0], [SERIES, 1]]);
    expect(getSyncInstructionDataDecoder().decode(sy.data!).maxDays).toBe(255);
    expect(disc(st.instructions[2]!.data!)).toEqual([...SETTLE_DISCRIMINATOR]);
    expect(st.instructions[2]!.accounts![2]!.address).toBe(LONG);
    await expect(mintPairInstructions(ctx(), { series: SERIES, q: 150n })).rejects.toMatchObject({ code: "NotLot" });
  });

  test("createIntent escrows via create_intent and creates the side ATA for delivery", async () => {
    const r = await createIntentInstructions(ctx(), {
      series: SERIES, side: "long", q: 2_000_000n, triggerKind: "below", triggerValue: 4_400_000n, maxPrice: 4_650_000n, daily: true, expiry: 1_900_000_000, nonce: 8n, positionNonce: 9n,
    });
    expect(r.created).toBe(intentPda(owner.address, 8n).address);
    expect(r.instructions[0]!.accounts![1]!.address).toBe(ata(owner.address, LONG));
    const a = getCreateIntentInstructionDataDecoder().decode(r.instructions[2]!.data!);
    expect([a.nonce, a.positionNonce, a.side, a.q, a.triggerKind, a.triggerValue, a.maxPrice, a.daily, a.expiry]).toEqual([8n, 9n, 0, 2_000_000n, 1, 4_400_000, 4_650_000, true, 1_900_000_000n]);
  });

  test("cancelIntent refunds rent to the stored payer; someone else's intent is refused", async () => {
    const r = await cancelIntentInstructions(ctx(), { intent: intentPda(owner.address, 7n).address });
    expect(r.instructions[1]!.accounts![2]!.address).toBe(OTHER);
    await expect(cancelIntentInstructions(ctx(), { intent: intentPda(OTHER, 7n).address })).rejects.toMatchObject({ code: "NotOwner" });
  });

  test("agent allowance create / update / revoke", async () => {
    const c = await createAgentAllowanceInstructions(ctx(), { agent: agent.address, budget: 50_000_000n, capPerTrade: 10_000_000n, tradesPerDay: 3, endTs: 1_900_000_000 });
    expect(c.created).toBe(allowancePda(owner.address, agent.address).address);
    const u = await updateAgentAllowanceInstructions(ctx(), { agent: agent.address, addBudget: 5n });
    const ua = getUpdateAllowanceInstructionDataDecoder().decode(u.instructions[0]!.data!);
    // Unchanged fields keep the stored values.
    expect([ua.capPerTrade, ua.tradesPerDay, ua.endTs, ua.addBudget]).toEqual([20_000_000n, 3, 1_900_000_000n, 5n]);
    const r = await revokeAgentAllowanceInstructions(ctx(), { agent: agent.address });
    expect(r.instructions[1]!.accounts![2]!.address).toBe(owner.address);
  });

  test("approveAgentTrade: Position PDA from approval.nonce, Phoenix accounts from the series market", async () => {
    const al = allowancePda(owner.address, agent.address).address;
    const r = await approveAgentTradeInstructions(ctx(), { approval: approvalPda(al, 11n).address });
    const acc = r.instructions[2]!.accounts!.map((a) => a.address);
    expect(r.created).toBe(positionPda(SERIES, owner.address, 11n).address);
    expect(acc).toContain(positionPda(SERIES, owner.address, 11n).address as Address);
    expect(acc).toContain(MARKET);
    expect(acc).toContain(address(HDR.baseVault));
    expect(acc).toContain(address(HDR.quoteVault));
    expect(acc[4]).toBe(agent.address); // approval_rent_payer
  });
});

// ---------------------------------------------------------------------------------------------
// Devnet: SIMULATE (never send) a lockCost against a live series with Phoenix markets.
// EMBR_DEVNET=1. The payer is a no-op signer for an existing tUSD holder (sigVerify off), so no key
// is used and nothing is spent.
// ---------------------------------------------------------------------------------------------
import { createNoopSigner } from "@solana/kit";
import { configFromEnv, createEmbrRpc } from "../src/config";
import { decodeConfig, decodeSeries as decSeries, decodeTokenAccount, fetchRawMany, identifyAccount } from "../src/decode";
import { loadTradeContext, lockCostPreview } from "../src/previews";
import { simulate } from "../src/tx";
import { TRADE_LOT } from "../src/math";

describe.skipIf(process.env.EMBR_DEVNET !== "1")("devnet: lockCost simulation", () => {
  test("Phoenix buy + stream_out simulates against the live program and book", async () => {
    const rpc = createEmbrRpc(configFromEnv());
    const all = await rpc.getProgramAccounts(address(PROGRAM_ID), { encoding: "base64" }).send();
    const list = all
      .map((p) => ({ address: p.pubkey, data: Uint8Array.from(Buffer.from(p.account.data[0], "base64")) }))
      .filter((p) => identifyAccount(p.data) === "Series")
      .map((p) => ({ address: p.address, s: decSeries(p.data) }))
      .filter((x) => x.s.longMarket !== DEFAULT_PUBKEY && x.s.k < x.s.n);
    if (list.length === 0) {
      console.log("devnet: no series with Phoenix markets yet; skipping the simulation");
      return;
    }
    const [cfgRaw] = await fetchRawMany(rpc, [configPda().address]);
    const cfg = decodeConfig(cfgRaw!.data);
    // A wallet that holds tUSD and SOL: the largest tUSD accounts, first one whose owner can pay.
    const largest = await rpc.getTokenLargestAccounts(cfg.usdMint).send();
    const holders = await fetchRawMany(rpc, largest.value.map((v) => v.address));
    // Never the maker: a taker that is also a resting maker hits Phoenix's self-trade Abort.
    const makers = new Set<string>();
    for (const { s } of list) {
      const [mk] = await fetchRawMany(rpc, [s.longMarket]);
      if (mk) for (const t of decodeMarket(mk.data).traders) makers.add(t.trader);
    }
    let payer: string | null = null;
    for (const h of holders) {
      if (!h) continue;
      const t = decodeTokenAccount(h.data);
      if (t.amount < 50_000_000n || makers.has(t.owner)) continue;
      const bal = await rpc.getBalance(t.owner).send();
      if (bal.value >= 10_000_000n && h.address === ata(t.owner, cfg.usdMint)) {
        payer = t.owner;
        break;
      }
    }
    expect(payer).not.toBeNull();
    const signer = createNoopSigner(address(payer!));
    for (const { address: sa, s } of list) {
      const tctx = await loadTradeContext(rpc, sa, { owner: payer! });
      const q = TRADE_LOT * 100n; // 1 token
      const pv = lockCostPreview(tctx, q);
      console.log(`devnet series ${sa} (month ${s.month}, k ${s.k}/${s.n}) preview for ${payer}:`, JSON.stringify(pv));
      if (tctx.long?.book.asks.length === 0) {
        console.log("devnet: the Long book has no asks; nothing to simulate against");
        continue;
      }
      const built = await lockCostInstructions({ rpc, signer }, { series: sa, q, nonce: 424242n }).catch((e) => e);
      if (built instanceof EmbrTxError) {
        console.log(`devnet: lockCost refused before simulation: ${built.code} ${built.message}`);
        continue;
      }
      const sim = await simulate({ rpc, signer }, built.instructions);
      console.log(`devnet lockCost simulation: ok=${sim.ok} units=${sim.unitsConsumed} limit=${sim.computeUnitLimit}${sim.error ? ` error=${sim.error.code} ${sim.error.detail ?? ""}` : ""}`);
      console.log(sim.logs.slice(-12).join("\n"));
      expect(sim.unitsConsumed).toBeGreaterThan(0);
      if (sim.ok) {
        expect(sim.logs.some((l) => l.includes(PHOENIX_PROGRAM_ID))).toBe(true);
        expect(sim.logs.some((l) => l.includes("Instruction: StreamOut"))).toBe(true);
      }
      return;
    }
  }, 60_000);
});

describe.skipIf(process.env.EMBR_DEVNET !== "1")("devnet: agent allowance simulation (works before any series exists)", () => {
  test("createAgentAllowance simulates against the live program; a too-big budget gives a typed error", async () => {
    const rpc = createEmbrRpc(configFromEnv());
    const [cfgRaw] = await fetchRawMany(rpc, [configPda().address]);
    const cfg = decodeConfig(cfgRaw!.data);
    const largest = await rpc.getTokenLargestAccounts(cfg.usdMint).send();
    const holders = await fetchRawMany(rpc, largest.value.map((v) => v.address));
    let holder: { owner: string; amount: bigint } | null = null;
    for (const h of holders) {
      if (!h) continue;
      const t = decodeTokenAccount(h.data);
      if (t.amount >= 10_000_000n && h.address === ata(t.owner, cfg.usdMint) && (await rpc.getBalance(t.owner).send()).value > 5_000_000n) {
        holder = { owner: t.owner, amount: t.amount };
        break;
      }
    }
    if (!holder) {
      console.log("devnet: no tUSD holder with SOL yet; skipping");
      return;
    }
    const signer = createNoopSigner(address(holder.owner));
    const agentKey = (await generateKeyPairSigner()).address;
    const ok = await createAgentAllowanceInstructions({ rpc, signer }, { agent: agentKey, budget: 1_000_000n, capPerTrade: 500_000n, tradesPerDay: 2, endTs: Math.floor(Date.now() / 1000) + 86_400 });
    const sim = await simulate({ rpc, signer }, ok.instructions);
    console.log(`devnet createAgentAllowance simulation as ${holder.owner}: ok=${sim.ok} units=${sim.unitsConsumed} limit=${sim.computeUnitLimit}${sim.error ? ` error=${sim.error.code}` : ""}`);
    expect(sim.ok).toBe(true);
    expect(sim.logs.some((l) => l.includes("Instruction: CreateAllowance"))).toBe(true);
    const tooBig = await createAgentAllowanceInstructions({ rpc, signer }, { agent: agentKey, budget: holder.amount + 1n, capPerTrade: 1n, tradesPerDay: 1, endTs: Math.floor(Date.now() / 1000) + 86_400 });
    const bad = await simulate({ rpc, signer }, tooBig.instructions);
    console.log(`devnet createAgentAllowance over budget: ok=${bad.ok} error=${bad.error?.code} (${bad.error?.detail ?? ""})`);
    expect(bad.ok).toBe(false);
    expect(["InsufficientFunds", "EscrowShort"]).toContain(bad.error!.code);
  }, 60_000);
});
