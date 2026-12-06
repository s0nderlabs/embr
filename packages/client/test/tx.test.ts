// PDAs (against the Codama finders), hand-encoded instructions, the 429 fallback transport (real
// HTTP against local servers), and buildAndSend's flow against a scripted RPC.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { base58Encode, getAssociatedTokenAddress } from "@embr/phoenix";
import { address, compileTransaction, getAddressEncoder, getProgramDerivedAddress, createDefaultRpcTransport, generateKeyPairSigner, getBase64Encoder, getTransactionDecoder, getTransactionEncoder, type KeyPairSigner } from "@solana/kit";
import * as gen from "../src/generated";
import {
  allowancePda,
  approvalPda,
  ata,
  configPda,
  execPda,
  execTokPda,
  execUsdPda,
  faucetUserPda,
  gpuIdBytes,
  gpuIdString,
  gpuIndexPda,
  intentPda,
  positionPda,
  randomNonce,
  seriesPda,
  vaultPda,
} from "../src/pda";
import { configFromApi, createEmbrRpc, createFallbackTransport } from "../src/config";
import { buildAndSend, buildMessage, computeUnitLimitIx, computeUnitPriceIx, createAtaIdempotentIx, messageSize, networkFeeLamports, simulate } from "../src/tx";
import { EmbrTxError } from "../src/decode";
import { PHOENIX_PROGRAM_ID, PROGRAM_ID } from "../src/constants";

const K1 = address("Exbhf93oxME29ZxtgpVMyC9PHvTZ4dLnGi5uP5rgHer6");
const K2 = address("GxKxH7dd252ksDCC6Aw7DUFjmqPdu67jTykKMz36dWWC");
const MINT = address("5vZ9wsPDrByuyW6MyzYZWLFxQwcwGKftVQqoxnKXE6fp");

describe("PDAs", () => {
  test("every seeded account equals the Codama finder", async () => {
    const gpu = gpuIndexPda("H100").address;
    const series = seriesPda(gpu, 24_324).address;
    const allowance = allowancePda(K2, K1).address;
    const pairs: [string, Promise<readonly [string, number]>][] = [
      [configPda().address, gen.findConfigPda()],
      [execPda().address, gen.findExecPda()],
      [execUsdPda().address, gen.findExecUsdPda()],
      [execTokPda(MINT).address, gen.findExecTokPda({ sideMint: MINT })],
      [gpu, gen.findGpuIndexPda({ gpuId: gpuIdBytes("H100") })],
      [series, gen.findSeriesPda({ gpuIndex: gpu, month: 24_324 })],
      [vaultPda(series).address, gen.findVaultPda({ series })],
      [positionPda(series, K2, 1_700_007n).address, gen.findPositionPda({ series, owner: K2, nonce: 1_700_007n })],
      [intentPda(K2, 42n).address, gen.findIntentPda({ owner: K2, nonce: 42n })],
      [allowance, gen.findAllowancePda({ owner: K2, agent: K1 })],
      [approvalPda(allowance, 9n).address, gen.findApprovalPda({ allowance, nonce: 9n })],
      [faucetUserPda(K2).address, gen.findFaucetUserPda({ recipient: K2 })],
    ];
    for (const [mine, theirs] of pairs) expect(mine).toBe((await theirs)[0]);
    // Fixed vector (seen on devnet: the not-yet-initialized config PDA of the deployed program).
    expect(configPda().address).toBe(address("Djebt9a1G2CyV5X84GwUBBVuWxijEuiqJaoNKyMhf567"));
    // Bumps come back too.
    expect(configPda().bump).toBe((await gen.findConfigPda())[1]);
  });

  test("gpu id bytes, ATA, nonces", () => {
    expect([...gpuIdBytes("dH100")]).toEqual([100, 72, 49, 48, 48, 0, 0, 0]);
    expect(gpuIdString(gpuIdBytes("B200"))).toBe("B200");
    expect(() => gpuIdBytes("TOOLONGID")).toThrow();
    expect(ata(K2, MINT)).toBe(address(getAssociatedTokenAddress(K2, MINT)));
    const n = randomNonce();
    expect(n > 0n && n < 2n ** 53n).toBe(true);
    expect(randomNonce()).not.toBe(n);
  });
});

describe("ATA and config", () => {
  test("ata() equals kit's own PDA derivation (independent of @embr/phoenix)", async () => {
    const e = getAddressEncoder();
    const [want] = await getProgramDerivedAddress({
      programAddress: address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
      seeds: [e.encode(K2), e.encode(address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")), e.encode(MINT)],
    });
    expect(ata(K2, MINT)).toBe(want);
  });

  test("configFromApi refuses program ids this client was not built for", () => {
    const base = { rpcHttp: "https://rpc.example", rpcFallbackHttp: "", programId: PROGRAM_ID, phoenixProgramId: PHOENIX_PROGRAM_ID };
    const c = configFromApi(base);
    expect(c.rpcUrl).toBe("https://rpc.example");
    expect(c.fallbackRpcUrl).toBeUndefined();
    expect(() => configFromApi({ ...base, programId: K1 })).toThrow(/embr program/);
    expect(() => configFromApi({ ...base, phoenixProgramId: K1 })).toThrow(/Phoenix program/);
  });
});

describe("hand-encoded instructions", () => {
  test("compute budget", () => {
    expect(Array.from(computeUnitLimitIx(123_456).data!)).toEqual([2, 0x40, 0xe2, 0x01, 0x00]);
    expect(Array.from(computeUnitPriceIx(1_000n).data!)).toEqual([3, 0xe8, 0x03, 0, 0, 0, 0, 0, 0]);
    expect(() => computeUnitLimitIx(1_400_001)).toThrow();
    expect(networkFeeLamports()).toBe(5_000n);
    expect(networkFeeLamports(1, 200_000, 1_000n)).toBe(5_200n);
  });
  test("ATA create idempotent", async () => {
    const payer = await generateKeyPairSigner();
    const ix = createAtaIdempotentIx({ payer, owner: K2, mint: MINT });
    expect(ix.programAddress).toBe(address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"));
    expect(Array.from(ix.data!)).toEqual([1]);
    expect(ix.accounts!.map((a) => a.address)).toEqual([payer.address, ata(K2, MINT), K2, MINT, address("11111111111111111111111111111111"), address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")]);
    expect(ix.accounts!.map((a) => a.role)).toEqual([3, 1, 0, 0, 0, 0]);
    expect(ix.ata).toBe(ata(K2, MINT));
  });
});

describe("429 fallback transport (real HTTP)", () => {
  let primaryHits = 0;
  let fallbackHits = 0;
  let primary: ReturnType<typeof Bun.serve>;
  let fallback: ReturnType<typeof Bun.serve>;
  beforeAll(() => {
    primary = Bun.serve({
      port: 0,
      fetch: () => {
        primaryHits++;
        return new Response("rate limited", { status: 429 });
      },
    });
    fallback = Bun.serve({
      port: 0,
      fetch: async (req) => {
        fallbackHits++;
        const body = (await req.json()) as { id: unknown };
        return Response.json({ jsonrpc: "2.0", id: body.id, result: 4242 });
      },
    });
  });
  afterAll(() => {
    primary.stop(true);
    fallback.stop(true);
  });

  test("a 429 from the primary is answered by the fallback, and the primary is benched", async () => {
    const rpc = createEmbrRpc({ rpcUrl: `http://localhost:${primary.port}`, fallbackRpcUrl: `http://localhost:${fallback.port}`, rateLimitCooldownMs: 60_000 });
    expect(await rpc.getSlot().send()).toBe(4242n);
    expect([primaryHits, fallbackHits]).toEqual([1, 1]);
    // Benched: the next call goes straight to the fallback.
    expect(await rpc.getSlot().send()).toBe(4242n);
    expect([primaryHits, fallbackHits]).toEqual([1, 2]);
  });

  test("no fallback: backs off and retries, then surfaces the 429", async () => {
    const waits: number[] = [];
    const t = createFallbackTransport({
      primary: createDefaultRpcTransport({ url: `http://localhost:${primary.port}` }),
      retries: 2,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    const before = primaryHits;
    await expect(t({ payload: { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] } } as never)).rejects.toThrow();
    expect(primaryHits - before).toBe(3);
    expect(waits).toEqual([400, 800]);
  });

  test("non-retryable errors (400) are not retried", async () => {
    const bad = Bun.serve({ port: 0, fetch: () => new Response("bad", { status: 400 }) });
    let fb = 0;
    const t = createFallbackTransport({
      primary: createDefaultRpcTransport({ url: `http://localhost:${bad.port}` }),
      fallback: (async () => {
        fb++;
        return { jsonrpc: "2.0", id: 1, result: 1 };
      }) as never,
    });
    await expect(t({ payload: { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] } } as never)).rejects.toThrow();
    expect(fb).toBe(0);
    bad.stop(true);
  });
});

// ---------------------------------------------------------------------------------------------
// buildAndSend against a scripted RPC
// ---------------------------------------------------------------------------------------------

type Script = {
  sim?: { err: unknown; logs: string[]; unitsConsumed: bigint };
  statuses: (null | { err: unknown; confirmationStatus: string; slot: bigint })[];
  heights: bigint[];
};

function fakeRpc(script: Script) {
  const sent: string[] = [];
  let bhCount = 0;
  let st = 0;
  let h = 0;
  const r = <T>(v: T) => ({ send: async () => v });
  const rpc = {
    getLatestBlockhash: () => r({ value: { blockhash: ["9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY"][bhCount++ % 2], lastValidBlockHeight: 100n } }),
    simulateTransaction: (_w: string) => r({ value: script.sim ?? { err: null, logs: ["ok"], unitsConsumed: 40_000n } }),
    sendTransaction: (w: string) => {
      sent.push(w);
      return r("sig");
    },
    getSignatureStatuses: () => r({ value: [script.statuses[Math.min(st++, script.statuses.length - 1)]] }),
    getBlockHeight: () => r(script.heights[Math.min(h++, script.heights.length - 1)]),
    getTransaction: () => r({ meta: { logMessages: ["Program log: from getTransaction"] } }),
  };
  return { rpc: rpc as never, sent };
}

describe("buildAndSend", () => {
  let signer: KeyPairSigner;
  beforeAll(async () => {
    signer = await generateKeyPairSigner();
  });
  const memoLike = () => ({ programAddress: address(PROGRAM_ID), accounts: [{ address: K1, role: 1 }], data: new Uint8Array([7, 7]) });

  test("simulates, sets CU limit = ceil(units * 1.1), signs, sends, confirms", async () => {
    const { rpc, sent } = fakeRpc({ statuses: [null, { err: null, confirmationStatus: "confirmed", slot: 77n }], heights: [10n] });
    const r = await buildAndSend({ rpc, signer }, [memoLike() as never], { pollMs: 1 });
    expect(r.unitsConsumed).toBe(40_000);
    expect(r.computeUnitLimit).toBe(44_000);
    expect(r.slot).toBe(77n);
    expect(r.attempts).toBe(1);
    // The wire transaction carries the final limit and is signed by our key.
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(sent[0]!));
    expect(tx.signatures[signer.address]).not.toBeNull();
    const msg = Uint8Array.from(tx.messageBytes);
    const hasLimit = [...msg].some((_, i) => msg[i] === 2 && msg[i + 1] === 0xe0 && msg[i + 2] === 0xab && msg[i + 3] === 0x00 && msg[i + 4] === 0x00);
    expect(hasLimit).toBe(true); // 44_000 = 0x0000abe0
    expect(r.signature.length).toBeGreaterThan(80);
  });

  test("blockhash expiry rebuilds with a fresh blockhash and signs again", async () => {
    const { rpc, sent } = fakeRpc({ statuses: [null, null, { err: null, confirmationStatus: "confirmed", slot: 5n }], heights: [101n, 10n] });
    const r = await buildAndSend({ rpc, signer }, [memoLike() as never], { pollMs: 1 });
    expect(r.attempts).toBe(2);
    expect(sent.length).toBe(2);
    expect(sent[0]).not.toBe(sent[1]);
  });

  test("a transaction that landed in the last valid block is not sent twice", async () => {
    const { rpc, sent } = fakeRpc({ statuses: [null, { err: null, confirmationStatus: "confirmed", slot: 9n }], heights: [101n] });
    const r = await buildAndSend({ rpc, signer }, [memoLike() as never], { pollMs: 1 });
    expect(r.attempts).toBe(1);
    expect(r.slot).toBe(9n);
    expect(sent.length).toBe(1);
  });

  test("a failed simulation throws the typed program error and sends nothing", async () => {
    const { rpc, sent } = fakeRpc({
      sim: { err: { InstructionError: [1, { Custom: 6018 }] }, logs: ["Program log: AnchorError ... Error Code: NotTradeLot. Error Number: 6018."], unitsConsumed: 5_000n },
      statuses: [],
      heights: [],
    });
    const e = await buildAndSend({ rpc, signer }, [memoLike() as never], { pollMs: 1 }).catch((x) => x);
    expect(e).toBeInstanceOf(EmbrTxError);
    expect((e as EmbrTxError).code).toBe("NotTradeLot");
    expect((e as EmbrTxError).logs?.length).toBe(1);
    expect(sent.length).toBe(0);
  });

  test("an on-chain failure is decoded from the signature status", async () => {
    const { rpc } = fakeRpc({ statuses: [{ err: { InstructionError: [1, { Custom: 6026 }] }, confirmationStatus: "confirmed", slot: 1n }], heights: [10n] });
    const e = (await buildAndSend({ rpc, signer }, [memoLike() as never], { pollMs: 1 }).catch((x) => x)) as EmbrTxError;
    expect(e.code).toBe("InsufficientFunds");
    expect(e.signature).toBeDefined();
    expect(e.logs).toEqual(["Program log: from getTransaction"]);
  });

  test("a wallet that refuses to sign gives WalletRejected", async () => {
    const { rpc } = fakeRpc({ statuses: [], heights: [] });
    const refusing = {
      address: signer.address,
      signTransactions: async () => {
        throw new Error("User rejected the request.");
      },
    };
    const e = (await buildAndSend({ rpc, signer: refusing as never }, [memoLike() as never], { pollMs: 1 }).catch((x) => x)) as EmbrTxError;
    expect(e.code).toBe("WalletRejected");
  });

  test("closing Privy's window (\"User exited\") is a WalletRejected, not a signing failure", async () => {
    const { rpc } = fakeRpc({ statuses: [], heights: [] });
    let calls = 0;
    const exiting = {
      address: signer.address,
      signTransactions: async () => {
        calls++;
        throw new Error("User exited the transaction flow");
      },
    };
    const e = (await buildAndSend({ rpc, signer: exiting as never }, [memoLike() as never], { pollMs: 1 }).catch((x) => x)) as EmbrTxError;
    expect(e.code).toBe("WalletRejected");
    expect(calls).toBe(1);
    // a signer crash that merely mentions "exited" stays a signing failure, with its text
    const crashing = { address: signer.address, signTransactions: async () => { throw new Error("signer worker exited unexpectedly"); } };
    const e2 = (await buildAndSend({ rpc, signer: crashing as never }, [memoLike() as never], { pollMs: 1 }).catch((x) => x)) as EmbrTxError;
    expect(e2.code).toBe("SimulationFailed");
    expect(e2.message).toContain("exited unexpectedly");
  });

  test("a sending signer (wallet-standard signAndSend) is used instead of sendTransaction", async () => {
    const { rpc, sent } = fakeRpc({ statuses: [{ err: null, confirmationStatus: "confirmed", slot: 3n }], heights: [10n] });
    const sigBytes = new Uint8Array(64).fill(9);
    const sending = { address: signer.address, signAndSendTransactions: async () => [sigBytes] };
    const r = await buildAndSend({ rpc, signer: sending as never }, [memoLike() as never], { pollMs: 1 });
    expect(sent.length).toBe(0);
    expect(r.signature).toBe(base58Encode(sigBytes)); // independent base58 (@embr/phoenix)
  });

  test("simulate() returns units and logs without signing", async () => {
    const { rpc } = fakeRpc({ sim: { err: null, logs: ["a", "b"], unitsConsumed: 100_000n }, statuses: [], heights: [] });
    const s = await simulate({ rpc, signer }, [memoLike() as never]);
    expect(s).toEqual({ ok: true, unitsConsumed: 100_000, logs: ["a", "b"], computeUnitLimit: 110_000 });
  });

  test("messageSize equals the compiled wire length", async () => {
    const many = Array.from({ length: 3 }, (_, i) => ({
      programAddress: address(PROGRAM_ID),
      accounts: Array.from({ length: 6 }, (_, j) => ({ address: positionPda(K1, K2, i * 10 + j).address, role: 1 })),
      data: new Uint8Array(60),
    }));
    const msg = buildMessage(signer, many as never, { blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", lastValidBlockHeight: 1n });
    const wire = getTransactionEncoder().encode(compileTransaction(msg));
    expect(messageSize(msg)).toBe(wire.length);
  });
});
