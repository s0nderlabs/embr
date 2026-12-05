// Devnet run of the Phoenix CPI prototype, built only with @embr/phoenix encoders.
// Fresh mints + fresh market (embr convention), maker quotes, decoder check,
// PDA-signed IOC buy and sell through the prototype program, a user-signed swap,
// then the full tombstone procedure. Prints signatures; never prints keys.
//
//   solana program deploy -u devnet -k ~/.config/embr/keys/embr-admin-devnet.json \
//     --program-id ~/.config/embr/keys/phoenix-cpi-program.json ../target/deploy/phoenix_cpi.so
//   bun run devnet.ts
//   solana program close 2xpwG6L7XQMa6EQ9uaS3NjfeWesoBCZHqYFQyh1R6M5k --bypass-warning -u devnet -k <admin>
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  createInitializeMint2Instruction,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  MINT_SIZE,
} from "@solana/spl-token";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as phx from "../../../packages/phoenix/src";

const RPC = process.env.RPC ?? "https://api.devnet.solana.com";
const PROTO = new PublicKey("2xpwG6L7XQMa6EQ9uaS3NjfeWesoBCZHqYFQyh1R6M5k");
const TOKEN = new PublicKey(phx.TOKEN_PROGRAM_ID);
const U = 1_000_000n;

const conn = new Connection(RPC, "confirmed");
const admin = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(`${process.env.HOME}/.config/embr/keys/embr-admin-devnet.json`, "utf8"))),
);
const out: Record<string, unknown> = { rpc: RPC, steps: [] as unknown[] };
const steps = out.steps as unknown[];
const log = (...a: unknown[]) => console.log(...a);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(f: () => Promise<T>, label: string): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (i < 5 && /429|Too Many|fetch failed|timed out|block height exceeded|Blockhash not found/i.test(msg)) {
        log(`  retry ${label} after: ${msg.slice(0, 80)}`);
        await sleep(2000 * (i + 1));
        continue;
      }
      throw e;
    }
  }
}

const web3Ix = (ix: phx.PhoenixInstruction) =>
  new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: phx.toLegacyKeys(ix).map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: Buffer.from(ix.data),
  });

// Resumable: addresses and finished steps live in .devnet-state.json (public keys only).
const STATE_FILE = new URL("./.devnet-state.json", import.meta.url);
const state: Record<string, any> = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
if (state.steps) steps.push(...state.steps);
process.on("unhandledRejection", (e: any) => log("  (ignored async rpc error)", String(e?.message ?? e).slice(0, 80)));

// No websockets: send, then poll signature status (the public RPC rate-limits subscriptions).
async function send(label: string, ixs: TransactionInstruction[], signers: Keypair[]) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const tx = new Transaction().add(...ixs);
    tx.feePayer = signers[0]!.publicKey;
    tx.recentBlockhash = (await retry(() => conn.getLatestBlockhash("confirmed"), "blockhash")).blockhash;
    tx.sign(...signers);
    const sig = await retry(() => conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" }), label);
    for (let i = 0; i < 30; i++) {
      await sleep(2000);
      const st = (await retry(() => conn.getSignatureStatuses([sig]), "status")).value[0];
      if (st?.err) throw new Error(`${label} failed: ${JSON.stringify(st.err)} (${sig})`);
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
        log(`OK ${label}: ${sig}`);
        steps.push({ label, sig });
        state.steps = steps;
        save();
        return sig;
      }
    }
    log(`  ${label}: not confirmed in 60 s, resending`);
  }
  throw new Error(`${label}: never confirmed`);
}

async function txMeta(sig: string) {
  for (let i = 0; i < 8; i++) {
    const tx = await retry(() => conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }), "getTransaction");
    if (tx?.meta) return tx.meta;
    await sleep(1500);
  }
  throw new Error(`no meta for ${sig}`);
}

async function tokenAmount(addr: PublicKey): Promise<bigint> {
  const r = await retry(() => conn.getTokenAccountBalance(addr, "confirmed"), "balance");
  return BigInt(r.value.amount);
}

const anchorIx = (name: string, args: Uint8Array, keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]) => {
  const disc = phx.sha256(new TextEncoder().encode(`global:${name}`)).subarray(0, 8);
  const data = new Uint8Array(8 + args.length);
  data.set(disc);
  data.set(args, 8);
  return new TransactionInstruction({ programId: PROTO, keys, data: Buffer.from(data) });
};
const u64le = (v: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
};

const A = admin.publicKey.toBase58();
const P = (s: string, w = false, sg = false) => ({ pubkey: new PublicKey(s), isSigner: sg, isWritable: w });

async function fetchMarket(market: string) {
  const acct = await retry(() => conn.getAccountInfo(new PublicKey(market), "confirmed"), "market");
  return acct ? phx.decodeMarket(new Uint8Array(acct.data)) : null;
}

(async () => {
  const startLamports = state.startLamports ?? (await retry(() => conn.getBalance(admin.publicKey), "balance"));
  state.startLamports = startLamports;
  save();
  log("admin", A, "SOL", startLamports / LAMPORTS_PER_SOL, state.market ? `(resuming, market ${state.market})` : "");
  const tombstoneOnly = process.argv.includes("--tombstone-only");

  // 1. mints: base (a stand-in Long) and quote (a stand-in tUSD), 6 dp, admin authority
  if (!state.baseMint) {
    const baseKp = Keypair.generate();
    const quoteKp = Keypair.generate();
    const mintRent = await retry(() => conn.getMinimumBalanceForRentExemption(MINT_SIZE), "rent");
    await send(
      "create mints",
      [
        SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: baseKp.publicKey, lamports: mintRent, space: MINT_SIZE, programId: TOKEN }),
        createInitializeMint2Instruction(baseKp.publicKey, 6, admin.publicKey, null),
        SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: quoteKp.publicKey, lamports: mintRent, space: MINT_SIZE, programId: TOKEN }),
        createInitializeMint2Instruction(quoteKp.publicKey, 6, admin.publicKey, null),
      ],
      [admin, baseKp, quoteKp],
    );
    state.baseMint = baseKp.publicKey.toBase58();
    state.quoteMint = quoteKp.publicKey.toBase58();
    save();
  }
  const base: string = state.baseMint;
  const quote: string = state.quoteMint;
  const baseMintPk = new PublicKey(base);
  const quoteMintPk = new PublicKey(quote);

  // 2. market account + InitializeMarket (starts PostOnly) + Active + maker seat
  if (!state.market) {
    const marketKp = Keypair.generate();
    const marketRent = await retry(() => conn.getMinimumBalanceForRentExemption(phx.EMBR_MARKET.space), "rent");
    state.marketRentLamports = marketRent;
    await send(
      "init market",
      [
        SystemProgram.createAccount({
          fromPubkey: admin.publicKey,
          newAccountPubkey: marketKp.publicKey,
          lamports: marketRent,
          space: phx.EMBR_MARKET.space,
          programId: new PublicKey(phx.PHOENIX_PROGRAM_ID),
        }),
        web3Ix(phx.initializeMarket({ market: marketKp.publicKey.toBase58(), marketCreator: A, baseMint: base, quoteMint: quote })),
      ],
      [admin, marketKp],
    );
    state.market = marketKp.publicKey.toBase58();
    save();
  }
  const market: string = state.market;
  const makerAccts = { market, trader: A, baseMint: base, quoteMint: quote };
  let m = await fetchMarket(market);
  if (!m) throw new Error("market account missing");

  if (!tombstoneOnly) {
    if (m.header.status === phx.MarketStatus.PostOnly) {
      await send(
        "activate + maker seat",
        [
          web3Ix(phx.changeMarketStatus({ authority: A, market, status: phx.MarketStatus.Active })),
          web3Ix(phx.requestSeatAuthorized({ authority: A, payer: A, market, trader: A })),
          web3Ix(phx.changeSeatStatus({ authority: A, market, trader: A, status: phx.SeatApprovalStatus.Approved })),
        ],
        [admin],
      );
      m = (await fetchMarket(market))!;
    }

    // 3. maker (admin) funds its ATAs and quotes: bid 10 @ 4.50, asks 10 @ 4.60 and 5 @ 4.70
    if (!state.quoted) {
      const aBase = phx.getAssociatedTokenAddress(A, base);
      const aQuote = phx.getAssociatedTokenAddress(A, quote);
      await send(
        "maker ATAs + mint",
        [
          createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, new PublicKey(aBase), admin.publicKey, baseMintPk),
          createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, new PublicKey(aQuote), admin.publicKey, quoteMintPk),
          createMintToInstruction(baseMintPk, new PublicKey(aBase), admin.publicKey, 20n * U),
          createMintToInstruction(quoteMintPk, new PublicKey(aQuote), admin.publicKey, 100n * U),
        ],
        [admin],
      );
      await send(
        "maker quotes",
        [
          web3Ix(
            phx.placeMultiplePostOnlyOrders({
              ...makerAccts,
              bids: [{ priceInTicks: 450n, sizeInBaseLots: 1_000n }],
              asks: [
                { priceInTicks: 460n, sizeInBaseLots: 1_000n },
                { priceInTicks: 470n, sizeInBaseLots: 500n },
              ],
            }),
          ),
        ],
        [admin],
      );
      state.quoted = true;
      save();
      m = (await fetchMarket(market))!;
    }

    // 4. decoder against the live account (only meaningful before any trade)
    if (!state.bookAfterQuotes) {
      const show = (ls: phx.Level[]) => ls.map((l) => ({ price: l.price.toString(), size: l.size.toString() }));
      state.bookAfterQuotes = { bids: show(m.book.bids), asks: show(m.book.asks), traders: m.traders.length };
      log("book", JSON.stringify(state.bookAfterQuotes));
      const okBook =
        m.book.bids.length === 1 &&
        m.book.bids[0]!.price === 4_500_000n &&
        m.book.bids[0]!.size === 10_000_000n &&
        m.book.asks.length === 2 &&
        m.book.asks[0]!.price === 4_600_000n &&
        m.book.asks[0]!.size === 10_000_000n &&
        m.book.asks[1]!.price === 4_700_000n &&
        m.book.asks[1]!.size === 5_000_000n;
      state.decoderMatchesQuotes = okBook;
      save();
      if (!okBook) throw new Error("decoded book does not match the quotes");
    }
    const header = m.header;

    // 5. prototype program: Exec PDA accounts, fund exec_usd with 50 tUSD
    const [exec] = phx.findProgramAddress(["exec"], PROTO.toBase58());
    const [execUsd] = phx.findProgramAddress(["exec_usd"], PROTO.toBase58());
    const [execTok] = phx.findProgramAddress(["exec_tok", phx.base58Decode(base)], PROTO.toBase58());
    state.exec = { exec, execUsd, execTok };
    if (!state.execReady) {
      await send(
        "init exec accounts",
        [
          anchorIx("init_exec_usd", new Uint8Array(), [P(A, true, true), P(exec), P(quote), P(execUsd, true), P(phx.TOKEN_PROGRAM_ID), P(phx.SYSTEM_PROGRAM_ID)]),
          anchorIx("init_exec_tok", new Uint8Array(), [P(A, true, true), P(exec), P(base), P(execTok, true), P(phx.TOKEN_PROGRAM_ID), P(phx.SYSTEM_PROGRAM_ID)]),
          createMintToInstruction(quoteMintPk, new PublicKey(execUsd), admin.publicKey, 50n * U),
        ],
        [admin],
      );
      state.execReady = true;
      save();
    }

    const swapKeys = [
      P(phx.PHOENIX_PROGRAM_ID),
      P(phx.PHOENIX_LOG_AUTHORITY),
      P(market, true),
      P(exec),
      P(execTok, true),
      P(execUsd, true),
      P(header.baseVault, true),
      P(header.quoteVault, true),
      P(phx.TOKEN_PROGRAM_ID),
    ];
    const cpiSwap = async (label: string, side: number, lots: bigint, ticks: bigint) => {
      const b0 = await tokenAmount(new PublicKey(execTok));
      const q0 = await tokenAmount(new PublicKey(execUsd));
      const args = new Uint8Array([side, ...u64le(lots), ...u64le(ticks)]);
      const sig = await send(label, [anchorIx("swap", args, swapKeys)], [admin]);
      const meta = await txMeta(sig);
      const b1 = await tokenAmount(new PublicKey(execTok));
      const q1 = await tokenAmount(new PublicKey(execUsd));
      const rd = (meta as any).returnData;
      const ret = rd ? Buffer.from(rd.data[0], "base64") : Buffer.alloc(16);
      const r = {
        label,
        sig,
        cu: meta.computeUnitsConsumed,
        returnBase: ret.readBigUInt64LE(0).toString(),
        returnQuote: ret.readBigUInt64LE(8).toString(),
        baseDelta: (b1 - b0).toString(),
        quoteDelta: (q1 - q0).toString(),
        cuLogs: (meta.logMessages ?? []).filter((l) => l.includes("consumed")),
      };
      log(" ", JSON.stringify(r));
      return r;
    };

    // 6. PDA-signed IOC buy 4 @ <= 4.65 and sell 2 @ >= 4.40 through the prototype (no seat)
    if (!state.cpiBuy) {
      state.cpiBuy = await cpiSwap("CPI buy 4 Long @<=4.65", 0, 400n, 465n);
      save();
    }
    if (!state.cpiSell) {
      state.cpiSell = await cpiSwap("CPI sell 2 Long @>=4.40", 1, 200n, 440n);
      save();
    }

    // 7. a full-fill IOC that cannot fill must fail (simulate only, nothing sent)
    if (!state.cpiTooBigSim) {
      const args = new Uint8Array([0, ...u64le(5_000n), ...u64le(1_000n)]);
      const tx = new Transaction().add(anchorIx("swap", args, swapKeys));
      tx.feePayer = admin.publicKey;
      tx.recentBlockhash = (await retry(() => conn.getLatestBlockhash(), "blockhash")).blockhash;
      tx.sign(admin);
      const sim = await retry(() => conn.simulateTransaction(tx), "simulate");
      state.cpiTooBigSim = { err: sim.value.err, minFillLog: (sim.value.logs ?? []).some((l) => l.includes("minimum fill")) };
      log("  oversize IOC simulation:", JSON.stringify(state.cpiTooBigSim));
      save();
    }

    // 8. user-signed swap built by buildUserBuy (fresh wallet, no seat, admin pays its ATAs)
    if (!state.userBuy) {
      const user = Keypair.generate();
      const Uk = user.publicKey.toBase58();
      const uBase = phx.getAssociatedTokenAddress(Uk, base);
      const uQuote = phx.getAssociatedTokenAddress(Uk, quote);
      await send(
        "user setup",
        [
          SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: user.publicKey, lamports: 1_000_000 }),
          createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, new PublicKey(uBase), user.publicKey, baseMintPk),
          createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, new PublicKey(uQuote), user.publicKey, quoteMintPk),
          createMintToInstruction(quoteMintPk, new PublicKey(uQuote), admin.publicKey, 10n * U),
        ],
        [admin],
      );
      const ub = phx.buildUserBuy({ market, header, takerFeeBps: m.market.takerFeeBps, trader: Uk, q: 1_000_000n, p: 4_650_000n });
      const usig = await send("user buy 1 Long @<=4.65", [web3Ix(ub.instruction)], [user]);
      const umeta = await txMeta(usig);
      state.userBuy = {
        user: Uk,
        sig: usig,
        cu: umeta.computeUnitsConsumed,
        base: (await tokenAmount(new PublicKey(uBase))).toString(),
        quote: (await tokenAmount(new PublicKey(uQuote))).toString(),
      };
      log("  user:", JSON.stringify(state.userBuy));
      save();
      const userLamports = await retry(() => conn.getBalance(user.publicKey), "balance");
      if (userLamports > 5000) {
        await send("user SOL back", [SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: admin.publicKey, lamports: userLamports - 5000 })], [user]);
      }
    }
  }

  // 9. tombstone: cancel + withdraw, retire + evict seat, Paused -> Closed -> Tombstoned
  m = await fetchMarket(market);
  if (m) {
    const before = await retry(() => conn.getBalance(admin.publicKey), "balance");
    const mine = m.traders.find((t) => t.trader === A);
    if (mine) {
      await send("maker cancel all + withdraw", [web3Ix(phx.cancelAllOrders(makerAccts)), web3Ix(phx.withdrawFunds(makerAccts))], [admin]);
      await send(
        "retire + evict seat",
        [
          web3Ix(phx.changeSeatStatus({ authority: A, market, trader: A, status: phx.SeatApprovalStatus.Retired })),
          web3Ix(phx.evictSeat({ ...makerAccts, authority: A })),
        ],
        [admin],
      );
    }
    const d2 = (await fetchMarket(market))!;
    state.beforeTombstone = { status: d2.header.statusName, bids: d2.book.bids.length, asks: d2.book.asks.length, traders: d2.traders.length };
    const path =
      d2.header.status === phx.MarketStatus.Closed
        ? [phx.MarketStatus.Tombstoned]
        : d2.header.status === phx.MarketStatus.Paused || d2.header.status === phx.MarketStatus.PostOnly
          ? [phx.MarketStatus.Closed, phx.MarketStatus.Tombstoned]
          : [phx.MarketStatus.Paused, phx.MarketStatus.Closed, phx.MarketStatus.Tombstoned];
    await send(
      `${path.map((s) => phx.MarketStatus[s]).join(" -> ")}`,
      path.map((status) => web3Ix(phx.changeMarketStatus({ authority: A, market, status }))),
      [admin],
    );
    const gone = await retry(() => conn.getAccountInfo(new PublicKey(market), "confirmed"), "market");
    const after = await retry(() => conn.getBalance(admin.publicKey), "balance");
    state.tombstone = {
      marketAccountAfter: gone ? { lamports: gone.lamports, owner: gone.owner.toBase58(), len: gone.data.length } : null,
      adminGainLamports: after - before,
    };
    log("tombstone:", JSON.stringify(state.tombstone));
  }
  const end = await retry(() => conn.getBalance(admin.publicKey), "balance");
  state.endLamports = end;
  state.spentLamports = startLamports - end;
  log("spent SOL so far (program still deployed):", (startLamports - end) / LAMPORTS_PER_SOL);
  save();
  writeFileSync(new URL("../devnet-run.json", import.meta.url), JSON.stringify({ rpc: RPC, ...state }, null, 1));
})().catch((e) => {
  console.error("FAIL", e?.message ?? e);
  if (e?.logs) console.error(e.logs.join("\n"));
  save();
  process.exit(1);
});
