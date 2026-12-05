// sendTx must never sign a second transaction while the first may still land.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { address, generateKeyPairSigner, getBase58Decoder, type Instruction, type KeyPairSigner } from "@solana/kit";
import { sendTiming, sendTx, setRpc, TxError } from "../src/chain";

const ok = <T>(v: T) => ({ send: async () => v });
const fail = (msg: string) => ({
  send: async () => {
    throw new Error(msg);
  },
});

/** Scripted fake RPC: records every broadcast signature and every blockhash fetch. */
function fakeRpc(s: {
  send?: (n: number) => Error | null;
  status: (sig: string, call: number, history: boolean) => any | Error;
  height: (call: number) => bigint;
}) {
  const log = { blockhashes: 0, sends: [] as { sig: string; skipPreflight: boolean }[], statusCalls: 0, heightCalls: 0 };
  const sigOf = (wire: string) => Buffer.from(wire, "base64").subarray(1, 65).toString("hex");
  const r: any = {
    getLatestBlockhash: () => {
      log.blockhashes++;
      // a new blockhash per fetch, so a re-signed transaction gets a new signature
      return ok({ value: { blockhash: getBase58Decoder().decode(Uint8Array.of(log.blockhashes, ...new Array(31).fill(7))), lastValidBlockHeight: 100n } });
    },
    sendTransaction: (wire: string, o: any) => {
      log.sends.push({ sig: sigOf(wire), skipPreflight: !!o?.skipPreflight });
      const e = o?.skipPreflight ? null : (s.send?.(log.sends.filter((x) => !x.skipPreflight).length) ?? null);
      return e ? fail(e.message) : ok("sig");
    },
    getSignatureStatuses: (_sigs: string[], o?: any) => {
      const v = s.status(log.sends[log.sends.length - 1]!.sig, ++log.statusCalls, !!o?.searchTransactionHistory);
      return v instanceof Error ? fail(v.message) : ok({ value: [v] });
    },
    getBlockHeight: () => ok(s.height(++log.heightCalls)),
  };
  return { r, log };
}

const IX = { programAddress: address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), accounts: [], data: new Uint8Array([1]) } as Instruction;
const CONFIRMED = { confirmationStatus: "confirmed", err: null };
let payer: KeyPairSigner;
const saved = { ...sendTiming };

beforeAll(async () => {
  payer = await generateKeyPairSigner();
  Object.assign(sendTiming, { pollMs: 1, backoffMs: 1, rebroadcastEvery: 2, unknownAfterMs: 2_000 });
});
afterAll(() => {
  Object.assign(sendTiming, saved);
  setRpc(null);
});

describe("sendTx", () => {
  test("a 429 while polling keeps watching the same signature (no re-sign)", async () => {
    const { r, log } = fakeRpc({
      status: (_s, n) => (n <= 3 ? new Error("HTTP error (429): Too Many Requests") : CONFIRMED),
      height: () => 50n,
    });
    setRpc(r);
    await sendTx("t", payer, [IX], { log: false });
    expect(log.blockhashes).toBe(1);
    expect(new Set(log.sends.map((x) => x.sig)).size).toBe(1);
  });

  test("a send that errors with ECONNRESET but landed is not re-signed", async () => {
    const { r, log } = fakeRpc({
      send: () => new Error("fetch failed: ECONNRESET"),
      status: (_s, n) => (n < 4 ? null : CONFIRMED),
      height: () => 50n,
    });
    setRpc(r);
    await sendTx("t", payer, [IX], { log: false });
    expect(log.blockhashes).toBe(1);
    expect(new Set(log.sends.map((x) => x.sig)).size).toBe(1);
    expect(log.sends.some((x) => x.skipPreflight)).toBe(true); // same bytes re-broadcast
  });

  test("re-signs only after the first blockhash has expired unseen", async () => {
    let first = "";
    const { r, log } = fakeRpc({
      status: (sig, _n, history) => {
        first ||= sig;
        if (sig === first) return null; // the first tx never lands
        return history ? null : CONFIRMED;
      },
      height: (n) => (n < 3 ? 99n : 101n),
    });
    setRpc(r);
    await sendTx("t", payer, [IX], { log: false });
    expect(log.blockhashes).toBe(2);
    expect(log.heightCalls).toBeGreaterThanOrEqual(3); // expiry was proven before re-signing
    expect(new Set(log.sends.map((x) => x.sig)).size).toBe(2);
  });

  test("the history check catches a late landing at expiry", async () => {
    const { r, log } = fakeRpc({
      status: (_s, _n, history) => (history ? CONFIRMED : null),
      height: () => 101n,
    });
    setRpc(r);
    await sendTx("t", payer, [IX], { log: false });
    expect(log.blockhashes).toBe(1);
  });

  test("an RPC that never answers ends in TxError, never a second signature", async () => {
    const { r, log } = fakeRpc({ status: () => new Error("fetch failed"), height: () => 50n });
    setRpc(r);
    await expect(sendTx("t", payer, [IX], { log: false })).rejects.toBeInstanceOf(TxError);
    expect(log.blockhashes).toBe(1);
  });

  test("a preflight 'Blockhash not found' is safe to re-sign at once", async () => {
    const { r, log } = fakeRpc({
      send: (n) => (n === 1 ? new Error("Transaction simulation: Blockhash not found") : null),
      status: () => CONFIRMED,
      height: () => 50n,
    });
    setRpc(r);
    await sendTx("t", payer, [IX], { log: false });
    expect(log.blockhashes).toBe(2);
  });

  test("an on-chain error throws TxError with the custom code", async () => {
    const { r } = fakeRpc({ status: () => ({ confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: 6005 }] } }), height: () => 50n });
    setRpc(r);
    const e = await sendTx("t", payer, [IX], { log: false }).catch((x) => x);
    expect(e).toBeInstanceOf(TxError);
    expect(e.info.custom).toBe(6005);
  });
});
