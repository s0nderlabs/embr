// Decoders: GpuIndex (zero-copy) against hand-laid bytes from the Rust struct and against Codama;
// Borsh accounts round-trip through the Codama encoders; error decoding to typed codes.
// Real devnet accounts: test/devnet.decode.test.ts (runs when EMBR_DEVNET=1).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { address, getAddressEncoder } from "@solana/kit";
import {
  decodeAgentAllowance,
  decodeApproval,
  decodeConfig,
  decodeFaucetUser,
  decodeGpuIndex,
  decodeIntent,
  decodeMint,
  decodePosition,
  decodeSeries,
  decodeTokenAccount,
  decodeTransactionError,
  failureFromLogs,
  GPU_INDEX_LAYOUT,
  PHOENIX_MIN_FILL_DETAIL,
  identifyAccount,
  newestFix,
  PROGRAM_ERROR_NAMES,
  programErrorName,
} from "../src/decode";
import {
  GPU_INDEX_DISCRIMINATOR,
  getAgentAllowanceEncoder,
  getApprovalEncoder,
  getConfigEncoder,
  getFaucetUserEncoder,
  getGpuIndexDecoder,
  getGpuIndexEncoder,
  getGpuIndexSize,
  getIntentEncoder,
  getPositionEncoder,
  getSeriesEncoder,
} from "../src/generated";
import { gpuIdBytes } from "../src/pda";
import { PHOENIX_PROGRAM_ID, PROGRAM_ID } from "../src/constants";

const A = (s: string) => address(s);
const K1 = A("Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
const K2 = A("GxKxH7dd252ksDCC6Aw7DUFjmqPdu67jTykKMz36dWWC");
const K3 = A("PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 0xff);

// Field sizes of `struct GpuIndex` / `struct Fix` in programs/embr/src/state.rs, in declaration
// order. Offsets are accumulated here independently of GPU_INDEX_LAYOUT.
const RUST_GPU_FIELDS: [string, number][] = [
  ["epoch_ts", 8], ["posters", 64], ["method_hash", 32], ["gpu_id", 8], ["label", 16],
  ["day_secs", 4], ["epoch_day", 4], ["grace_secs", 4], ["first_day", 4], ["first_value", 4], ["next_day", 4], ["last_value", 4],
  ["demo", 1], ["has_first", 1], ["bump", 1], ["pad", 1], ["ring", 96 * 56], ["reserved", 64],
];
const RUST_FIX_FIELDS: [string, number][] = [["posted_ts", 8], ["day", 4], ["value", 4], ["evidence_hash", 32], ["status", 1], ["flags", 1], ["n", 1], ["fresh", 1], ["pad", 4]];
function offsets(fields: [string, number][], start: number): Record<string, number> {
  const o: Record<string, number> = {};
  let at = start;
  for (const [n, sz] of fields) {
    o[n] = at;
    at += sz;
  }
  o.__end = at;
  return o;
}

/** A GpuIndex laid out by hand with the Rust offsets (8-byte discriminator first). */
function handGpuIndex() {
  const o = offsets(RUST_GPU_FIELDS, 8);
  const f = offsets(RUST_FIX_FIELDS, 0);
  const b = new Uint8Array(o.__end!);
  const dv = new DataView(b.buffer);
  b.set(GPU_INDEX_DISCRIMINATOR, 0);
  dv.setBigInt64(o.epoch_ts!, 1_796_626_500n, true);
  b.set(getAddressEncoder().encode(K1), o.posters!);
  b.set(getAddressEncoder().encode(K2), o.posters! + 32);
  b.set(bytes(32, 7), o.method_hash!);
  b.set(gpuIdBytes("dH100"), o.gpu_id!);
  b.set(new TextEncoder().encode("H100 demo"), o.label!);
  dv.setUint32(o.day_secs!, 600, true);
  dv.setUint32(o.epoch_day!, 20_788, true);
  dv.setUint32(o.grace_secs!, 120, true);
  dv.setUint32(o.first_day!, 20_700, true);
  dv.setUint32(o.first_value!, 4_590_000, true);
  dv.setUint32(o.next_day!, 20_800, true);
  dv.setUint32(o.last_value!, 4_620_000, true);
  b[o.demo!] = 1;
  b[o.has_first!] = 1;
  b[o.bump!] = 254;
  // Two written days: 20_799 (newest, CRE, late) and 20_798 (carried).
  const put = (day: number, value: number, status: number, flags: number, n: number, fresh: number, ts: bigint) => {
    const s = o.ring! + (day % 96) * 56;
    dv.setBigInt64(s + f.posted_ts!, ts, true);
    dv.setUint32(s + f.day!, day, true);
    dv.setUint32(s + f.value!, value, true);
    b.set(bytes(32, day & 0xff), s + f.evidence_hash!);
    b[s + f.status!] = status;
    b[s + f.flags!] = flags;
    b[s + f.n!] = n;
    b[s + f.fresh!] = fresh;
  };
  put(20_799, 4_620_000, 1, 3, 5, 4, 1_796_700_000n);
  put(20_798, 4_590_000, 3, 0, 0, 0, 1_796_699_400n);
  return b;
}

describe("GpuIndex (zero-copy) layout", () => {
  test("Rust field sizes add up to the on-chain size, and every offset matches GPU_INDEX_LAYOUT", () => {
    const o = offsets(RUST_GPU_FIELDS, 8);
    expect(o.__end).toBe(5608);
    expect(getGpuIndexSize()).toBe(5608);
    expect(GPU_INDEX_LAYOUT.size).toBe(5608);
    expect(o.ring! % 8).toBe(0); // Fix has align 8: no implicit padding before the ring
    const map: Record<string, keyof typeof GPU_INDEX_LAYOUT> = {
      epoch_ts: "epochTs", posters: "posters", method_hash: "methodHash", gpu_id: "gpuId", label: "label",
      day_secs: "daySecs", epoch_day: "epochDay", grace_secs: "graceSecs", first_day: "firstDay", first_value: "firstValue",
      next_day: "nextDay", last_value: "lastValue", demo: "demo", has_first: "hasFirst", bump: "bump", pad: "pad", ring: "ring", reserved: "reserved",
    };
    for (const [rust, ts] of Object.entries(map)) expect([rust, GPU_INDEX_LAYOUT[ts]]).toEqual([rust, o[rust]!]);
    expect(offsets(RUST_FIX_FIELDS, 0).__end).toBe(56);
  });

  test("hand-laid bytes decode the same with our decoder and with Codama's", () => {
    const b = handGpuIndex();
    const g = decodeGpuIndex(b);
    const c = getGpuIndexDecoder().decode(b);
    expect(g.epochTs).toBe(1_796_626_500n);
    expect(c.epochTs).toBe(1_796_626_500n);
    expect(g.posters).toEqual([K1, K2]);
    expect(c.posters).toEqual([K1, K2]);
    expect(g.gpuId).toBe("dH100");
    expect(g.label).toBe("H100 demo");
    expect([g.daySecs, g.epochDay, g.graceSecs, g.firstDay, g.firstValue, g.nextDay, g.lastValue]).toEqual([600, 20_788, 120, 20_700, 4_590_000, 20_800, 4_620_000]);
    expect([c.daySecs, c.epochDay, c.graceSecs, c.firstDay, c.firstValue, c.nextDay, c.lastValue]).toEqual([600, 20_788, 120, 20_700, 4_590_000, 20_800, 4_620_000]);
    expect([g.demo, g.hasFirst, g.bump]).toEqual([true, true, 254]);
    expect([c.demo, c.hasFirst, c.bump]).toEqual([1, 1, 254]);
    for (let i = 0; i < 96; i++) {
      const a = g.ring[i]!;
      const z = c.ring[i]!;
      expect([a.day, a.value, a.status, a.flags, a.n, a.fresh, a.postedTs]).toEqual([z.day, z.value, z.status, z.flags, z.n, z.fresh, z.postedTs]);
      expect(a.evidenceHash).toEqual(Uint8Array.from(z.evidenceHash));
    }
    const newest = newestFix(g)!;
    expect(newest.day).toBe(20_799);
    expect(newest.statusName).toBe("DEGRADED");
    expect(newest.late && newest.cre).toBe(true);
    expect([newest.n, newest.fresh]).toEqual([5, 4]);
    expect(g.ring[20_798 % 96]!.statusName).toBe("CARRIED");
    expect(g.ring[0]!.written).toBe(false);
  });

  test("Codama-encoded bytes are byte-identical to the hand layout and decode back", () => {
    const b = handGpuIndex();
    const c = getGpuIndexDecoder().decode(b);
    const re = Uint8Array.from(getGpuIndexEncoder().encode(c));
    expect(re).toEqual(b);
    expect(identifyAccount(b)).toBe("GpuIndex");
  });

  test("wrong discriminator or short data is refused", () => {
    const b = handGpuIndex();
    b[0] = b[0]! ^ 1;
    expect(() => decodeGpuIndex(b)).toThrow(/discriminator/);
    expect(() => decodeGpuIndex(handGpuIndex().slice(0, 5000))).toThrow(/5608/);
  });
});

describe("Borsh accounts round-trip", () => {
  const reserved = new Uint8Array(64);
  test("Config", () => {
    const d = getConfigEncoder().encode({
      admin: K1, usdMint: K2, faucetOperators: [K1, K2], creForwarder: K3, creTransmitter: K1,
      creWorkflowOwner: bytes(20, 1), creWorkflowName: bytes(10, 2), dripAmount: 100_000_000n, dripLamports: 50_000_000n,
      dripPeriodSecs: 86_400, faucetCapTotal: 10n ** 12n, faucetDripped: 5n, phoenixProgram: K3, bump: 255, reserved,
    });
    const c = decodeConfig(Uint8Array.from(d));
    expect(c.usdMint).toBe(K2);
    expect(c.phoenixProgram).toBe(K3);
    expect(c.dripPeriodSecs).toBe(86_400);
    expect(identifyAccount(Uint8Array.from(d))).toBe("Config");
  });
  test("Series", () => {
    const d = getSeriesEncoder().encode({
      gpuIndex: K1, longMint: K2, shortMint: K3, vault: K1, longMarket: K2, shortMarket: K3, month: 24_323, startDay: 20_788, n: 31,
      startTs: 1_796_626_500n, daySecs: 600, floor: 2_250_000, cap: 9_200_000, x0: 4_590_000, bandGrade: 2, methodHash: bytes(32, 3),
      k: 12, s: 55_030_000n, lastX: 4_590_000, ledger: 0n, nextPositionId: 4n, longInPositions: 0n, shortInPositions: 0n,
      bump: 253, vaultBump: 252, execLongTokBump: 251, execShortTokBump: 250, reserved,
    });
    const s = decodeSeries(Uint8Array.from(d));
    expect([s.month, s.n, s.k, s.floor, s.cap, s.s]).toEqual([24_323, 31, 12, 2_250_000, 9_200_000, 55_030_000n]);
    expect(() => decodePosition(Uint8Array.from(d))).toThrow(/Position/);
  });
  test("Position, Intent, AgentAllowance, Approval, FaucetUser", () => {
    const p = decodePosition(Uint8Array.from(getPositionEncoder().encode({
      series: K1, owner: K2, payee: K2, rentPayer: K2, id: 1n, nonce: 1_700_007n, side: 0, daily: true, closed: false, openedK: 3, q: 100_000_000n, paid: 315_419_354n, bump: 251, reserved,
    })));
    expect([p.daily, p.closed, p.q, p.paid]).toEqual([true, false, 100_000_000n, 315_419_354n]);
    const i = decodeIntent(Uint8Array.from(getIntentEncoder().encode({
      owner: K2, series: K1, rentPayer: K2, nonce: 9n, positionNonce: 10n, side: 1, q: 50_000_000n, triggerKind: 1, triggerValue: 4_400_000,
      maxPrice: 4_650_000, daily: true, expiry: 1_800_000_000n, createdDay: 20_800, escrow: 232_500_000n, bump: 250, reserved,
    })));
    expect([i.side, i.triggerKind, i.daily, i.escrow]).toEqual([1, 1, true, 232_500_000n]);
    const al = decodeAgentAllowance(Uint8Array.from(getAgentAllowanceEncoder().encode({
      owner: K2, agent: K1, rentPayer: K2, budget: 100n, spent: 1n, escrow: 99n, capPerTrade: 50n, tradesPerDay: 3, tradesToday: 1,
      dayStartTs: 1n, endTs: 2n, createdTs: 0n, bump: 249, reserved,
    })));
    expect([al.agent, al.escrow, al.tradesPerDay]).toEqual([K1, 99n, 3]);
    const ap = decodeApproval(Uint8Array.from(getApprovalEncoder().encode({
      allowance: K1, series: K2, rentPayer: K3, nonce: 77n, side: 0, q: 10_000n, maxPrice: 4_650_000, daily: false, expiresTs: 5n, bump: 248, reserved,
    })));
    expect([ap.nonce, ap.daily, ap.rentPayer]).toEqual([77n, false, K3]);
    const fu = decodeFaucetUser(Uint8Array.from(getFaucetUserEncoder().encode({ nextDripTs: 123n, total: 456n, bump: 247, reserved })));
    expect([fu.nextDripTs, fu.total]).toEqual([123n, 456n]);
  });
});

describe("SPL token readers", () => {
  test("token account and mint", () => {
    const t = new Uint8Array(165);
    t.set(getAddressEncoder().encode(K1), 0);
    t.set(getAddressEncoder().encode(K2), 32);
    new DataView(t.buffer).setBigUint64(64, 123_456_789n, true);
    t[108] = 1;
    expect(decodeTokenAccount(t)).toEqual({ mint: K1, owner: K2, amount: 123_456_789n, state: 1 });
    const m = new Uint8Array(82);
    new DataView(m.buffer).setUint32(0, 1, true);
    m.set(getAddressEncoder().encode(K3), 4);
    new DataView(m.buffer).setBigUint64(36, 77n, true);
    m[44] = 6;
    expect(decodeMint(m)).toEqual({ mintAuthority: K3, supply: 77n, decimals: 6, freezeAuthority: null });
  });
});

describe("error decoding", () => {
  test("the name table matches the IDL error list exactly", () => {
    const idl = JSON.parse(readFileSync(join(import.meta.dir, "..", "idl", "embr.json"), "utf8"));
    const fromIdl = (idl.errors as { code: number; name: string }[]).map((e) => [e.code, e.name]);
    expect(PROGRAM_ERROR_NAMES.map((n, i): (string | number)[] => [6000 + i, n])).toEqual(fromIdl);
    expect(programErrorName(6018)).toBe("NotTradeLot");
    expect(programErrorName(5999)).toBeNull();
  });

  test("embr custom error by instruction index", () => {
    const e = decodeTransactionError({ InstructionError: [3, { Custom: 6018 }] }, { programIds: ["C", "A", "A", PROGRAM_ID] });
    expect(e.code).toBe("NotTradeLot");
    expect(e.programCode).toBe(6018);
    expect(e.instructionIndex).toBe(3);
  });

  test("bigint shapes from kit are accepted", () => {
    const e = decodeTransactionError({ InstructionError: [1n, { Custom: 6032n }] }, { programIds: ["C", PROGRAM_ID] });
    expect(e.code).toBe("PriceAboveMax");
  });

  test("a Phoenix IOC that cannot fill maps to SlippageTooHigh (top-level swap)", () => {
    const logs = [
      `Program ${PHOENIX_PROGRAM_ID} invoke [1]`,
      "Program log: IOC order failed to meet minimum fill requirements",
      `Program ${PHOENIX_PROGRAM_ID} failed: custom program error: 0xf`,
    ];
    const e = decodeTransactionError({ InstructionError: [3, { Custom: 15 }] }, { programIds: ["C", "A", "A", PHOENIX_PROGRAM_ID], logs });
    expect(e.code).toBe("SlippageTooHigh");
    expect(e.program).toBe(PHOENIX_PROGRAM_ID);
  });

  test("Phoenix self-trade abort (taker is a resting maker) is a PhoenixError, not slippage", () => {
    const logs = ["Program log: PhoenixInstruction::Swap", "Program log: Encountered error matching order", `Program ${PHOENIX_PROGRAM_ID} failed: custom program error: 0xf`];
    const e = decodeTransactionError({ InstructionError: [3, { Custom: 15 }] }, { programIds: ["C", "A", "A", PHOENIX_PROGRAM_ID], logs });
    expect(e.code).toBe("PhoenixError");
    expect(e.detail).toContain("self trade");
  });

  test("a CPI failure is attributed to the inner program through the logs", () => {
    const logs = [
      `Program ${PROGRAM_ID} invoke [1]`,
      `Program ${PHOENIX_PROGRAM_ID} invoke [2]`,
      `Program ${PHOENIX_PROGRAM_ID} failed: custom program error: 0xf`,
      `Program ${PROGRAM_ID} failed: custom program error: 0xf`,
    ];
    expect(failureFromLogs(logs)!.program).toBe(PHOENIX_PROGRAM_ID);
    const e = decodeTransactionError({ InstructionError: [1, { Custom: 15 }] }, { programIds: ["C", PROGRAM_ID], logs });
    expect(e.code).toBe("SlippageTooHigh");
  });

  test("Anchor account errors map to BadAccount, token insufficient funds to InsufficientFunds", () => {
    const logs = ["Program log: AnchorError caused by account: owner_tok. Error Code: AccountNotInitialized. Error Number: 3012. Error Message: x."];
    const a = decodeTransactionError({ InstructionError: [1, { Custom: 3012 }] }, { programIds: ["C", PROGRAM_ID], logs });
    expect(a.code).toBe("BadAccount");
    expect(a.detail).toContain("AccountNotInitialized");
    const t = decodeTransactionError({ InstructionError: [2, { Custom: 1 }] }, { programIds: ["C", "A", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"] });
    expect(t.code).toBe("InsufficientFunds");
  });

  test("top-level runtime errors", () => {
    expect(decodeTransactionError("BlockhashNotFound").code).toBe("BlockhashExpired");
    expect(decodeTransactionError("InsufficientFundsForFee").code).toBe("InsufficientFunds");
    expect(decodeTransactionError("AccountNotFound").code).toBe("SimulationFailed");
    expect(decodeTransactionError({ InstructionError: [0, "InvalidAccountData"] }, { programIds: [PROGRAM_ID] }).code).toBe("SimulationFailed");
  });

  test("object-form runtime errors with data: InsufficientFundsForRent is InsufficientFunds", () => {
    const e = decodeTransactionError({ InsufficientFundsForRent: { account_index: 3 } });
    expect(e.code).toBe("InsufficientFunds");
    expect(e.message).toContain("not enough SOL");
    expect(decodeTransactionError({ DuplicateInstruction: 2 }).code).toBe("SimulationFailed");
  });

  test("Phoenix min-fill Custom(15) carries the clear 'not enough on the book at your price' detail", () => {
    const top = decodeTransactionError({ InstructionError: [3, { Custom: 15 }] }, { programIds: ["C", "A", "A", PHOENIX_PROGRAM_ID] });
    expect(top.code).toBe("SlippageTooHigh");
    expect(top.detail).toBe(PHOENIX_MIN_FILL_DETAIL);
    expect(top.message).toContain("not enough on the book at your price");
    // Through an embr CPI (execute_intent / approve_trade) with no logs: still the min-fill code.
    const cpi = decodeTransactionError({ InstructionError: [1, { Custom: 15 }] }, { programIds: ["C", PROGRAM_ID] });
    expect(cpi.code).toBe("SlippageTooHigh");
    expect(cpi.detail).toBe(PHOENIX_MIN_FILL_DETAIL);
    // ... and a self-trade abort seen through embr stays a PhoenixError.
    const self = decodeTransactionError({ InstructionError: [1, { Custom: 15 }] }, { programIds: ["C", PROGRAM_ID], logs: ["Program log: Encountered error matching order"] });
    expect(self.code).toBe("PhoenixError");
  });
});

// ---------------------------------------------------------------------------------------------
// Real devnet accounts (EMBR_DEVNET=1; RPC from EMBR_RPC_URL, else public devnet).
// ---------------------------------------------------------------------------------------------
import { configFromEnv, createEmbrRpc } from "../src/config";
import { configPda as cfgPda, execPda, gpuIndexPda } from "../src/pda";
import { decodeExec, fetchRawMany, identifyAccount as ident } from "../src/decode";
import { getConfigDecoder, getConfigEncoder as cfgEnc, getSeriesDecoder, getSeriesEncoder as serEnc } from "../src/generated";

const DEVNET = process.env.EMBR_DEVNET === "1";
describe.skipIf(!DEVNET)("devnet: decoders against the live program accounts", () => {
  const rpc = createEmbrRpc(configFromEnv());
  const json = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v));

  test("Config and Exec decode and re-encode byte for byte", async () => {
    const [c, e] = await fetchRawMany(rpc, [cfgPda().address, execPda().address]);
    expect(c && e).toBeTruthy();
    expect(c!.owner).toBe(address(PROGRAM_ID));
    const cfg = decodeConfig(c!.data);
    expect(cfg.phoenixProgram).toBe(address(PHOENIX_PROGRAM_ID));
    expect(Array.from(cfgEnc().encode(getConfigDecoder().decode(c!.data)))).toEqual(Array.from(c!.data));
    expect(ident(e!.data)).toBe("Exec");
    expect(decodeExec(e!.data).bump).toBe(execPda().bump);
    console.log(`devnet Config ${cfgPda().address}: usdMint ${cfg.usdMint}, admin ${cfg.admin}`);
  });

  test("every GpuIndex: PDA from the ASCII id, our zero-copy decoder == Codama, re-encode == raw bytes", async () => {
    const ids = ["H100", "H200", "B200", "dH100"];
    const raws = await fetchRawMany(rpc, ids.map((id) => gpuIndexPda(id).address));
    let seen = 0;
    for (const [i, raw] of raws.entries()) {
      if (!raw) continue;
      seen++;
      expect(raw.data.length).toBe(5608);
      const g = decodeGpuIndex(raw.data);
      const c = getGpuIndexDecoder().decode(raw.data);
      expect(g.gpuId).toBe(ids[i]!);
      expect(g.bump).toBe(gpuIndexPda(ids[i]!).bump);
      expect(json([g.epochTs, g.posters, g.daySecs, g.epochDay, g.graceSecs, g.firstDay, g.firstValue, g.nextDay, g.lastValue, g.bump])).toBe(
        json([c.epochTs, c.posters, c.daySecs, c.epochDay, c.graceSecs, c.firstDay, c.firstValue, c.nextDay, c.lastValue, c.bump]),
      );
      expect([g.demo, g.hasFirst]).toEqual([c.demo === 1, c.hasFirst === 1]);
      for (let k = 0; k < 96; k++) {
        const a = g.ring[k]!;
        const z = c.ring[k]!;
        expect(json([a.day, a.value, a.status, a.flags, a.n, a.fresh, a.postedTs])).toBe(json([z.day, z.value, z.status, z.flags, z.n, z.fresh, z.postedTs]));
      }
      expect(Array.from(getGpuIndexEncoder().encode(c))).toEqual(Array.from(raw.data));
      console.log(`devnet GpuIndex ${ids[i]} ${gpuIndexPda(ids[i]!).address}: "${g.label}" daySecs ${g.daySecs} nextDay ${g.nextDay} written ${g.ring.filter((f) => f.written).length}`);
    }
    expect(seen).toBeGreaterThan(0);
  });

  test("every Series on chain decodes and re-encodes byte for byte", async () => {
    const all = await rpc.getProgramAccounts(address(PROGRAM_ID), { encoding: "base64" }).send();
    let n = 0;
    for (const p of all) {
      const d = Uint8Array.from(Buffer.from(p.account.data[0], "base64"));
      if (ident(d) !== "Series") continue;
      n++;
      const s = decodeSeries(d);
      expect(Array.from(serEnc().encode(getSeriesDecoder().decode(d)))).toEqual(Array.from(d));
      console.log(`devnet Series ${p.pubkey}: month ${s.month} n ${s.n} k ${s.k} F ${s.floor} C ${s.cap} markets ${s.longMarket} / ${s.shortMarket}`);
    }
    console.log(`devnet Series accounts: ${n}`);
  });
});
