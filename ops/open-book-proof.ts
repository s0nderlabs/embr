// Open-book proof on devnet, on a throwaway market with two throwaway mints (nothing embr uses):
//   1. admin creates a 512/512/1153 market, approves the keeper as maker, hands it to the Phoenix
//      Seat Manager (keeper = designated market maker);
//   2. a brand-new wallet claims its OWN seat (no admin signature), posts a bid and an ask, cancels
//      the bid by id;
//   3. the keeper (a different trader) takes the user's ask with an IOC swap; the user withdraws
//      the proceeds that landed as free funds;
//   4. admin reclaims the market from the Seat Manager, force-cancels the user's leftovers, evicts
//      everyone and tombstones it (rent back); the throwaway wallet returns its SOL.
// Explorer links are printed for each step.
//
//   bun ops/open-book-proof.ts
import * as phx from "../packages/phoenix/src/index";
import { generateKeyPairSigner, type Instruction, type KeyPairSigner } from "../apps/keeper/node_modules/@solana/kit";
import { balance, getAccount, loadSigner, rentExempt, sendTx, tokenBalance } from "../apps/keeper/src/chain";
import { kitIx } from "../apps/keeper/src/embr";
import { keyPath } from "../apps/keeper/src/env";
import { ensureMarket, tombstoneMarket } from "../apps/keeper/src/markets";
import { MINT_SIZE, TOKEN_PROGRAM, ata, createAccount, createAtaIdempotent, initializeMint2, transferSol } from "../apps/keeper/src/spl";

const EX = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const admin = await loadSigner(keyPath("embr-admin-devnet"));
const keeper = await loadSigner(keyPath("keeper"));

function mintTo(a: { mint: string; to: string; authority: string; amount: bigint }): Instruction {
  const data = new Uint8Array(9);
  data[0] = 7;
  new DataView(data.buffer).setBigUint64(1, a.amount, true);
  return kitIx({
    programAddress: TOKEN_PROGRAM,
    accounts: [
      { address: a.mint, role: phx.AccountRole.WRITABLE },
      { address: a.to, role: phx.AccountRole.WRITABLE },
      { address: a.authority, role: phx.AccountRole.READONLY_SIGNER },
    ],
    data,
  } as phx.PhoenixInstruction);
}

async function newMint(label: string): Promise<KeyPairSigner> {
  const m = await generateKeyPairSigner();
  await sendTx(`create ${label} mint`, admin, [
    createAccount({ payer: admin.address, newAccount: m.address, lamports: await rentExempt(MINT_SIZE), space: MINT_SIZE, owner: TOKEN_PROGRAM }),
    initializeMint2({ mint: m.address, decimals: 6, mintAuthority: admin.address }),
  ], { signers: [m] });
  return m;
}

const base = await newMint("proof base");
const quote = await newMint("proof quote");
const user = await generateKeyPairSigner();
console.log(`throwaway user ${user.address}`);

// funds: the user gets SOL for fees + seat, and both traders get both tokens
const U = 1_000_000n;
const fund = await sendTx("fund user + tokens", admin, [
  transferSol({ from: admin.address, to: user.address, lamports: 30_000_000n }),
  ...[user.address, keeper.address].flatMap((o) => [
    createAtaIdempotent({ payer: admin.address, owner: o, mint: base.address }),
    createAtaIdempotent({ payer: admin.address, owner: o, mint: quote.address }),
    mintTo({ mint: base.address, to: ata(o, base.address), authority: admin.address, amount: 100n * U }),
    mintTo({ mint: quote.address, to: ata(o, quote.address), authority: admin.address, amount: 1_000n * U }),
  ]),
]);
console.log(`0. funded: ${EX(fund)}`);

// 1. open market
const seed = `embr-proof-${Date.now().toString(36)}`;
const { market, sigs } = await ensureMarket({ authority: admin, maker: keeper.address, baseMint: base.address, quoteMint: quote.address, seed, label: "proof" });
let h = phx.decodeMarketHeader((await getAccount(market))!.data);
console.log(`1. market ${market} seats ${h.numSeats}, authority = Seat Manager PDA: ${h.authority === phx.getSeatManagerAddress(market)}`);
for (const [k, s] of Object.entries(sigs)) console.log(`   ${k}: ${EX(s)}`);
if (h.authority !== phx.getSeatManagerAddress(market)) throw new Error("hand-over did not happen");

const accts = { market, baseMint: base.address, quoteMint: quote.address, baseVault: h.baseVault, quoteVault: h.quoteVault };
const tick = (usd: number) => BigInt(Math.round(usd * 100)); // $0.01 ticks
const lots = (tokens: bigint) => tokens * 100n; // base lot = 0.01 token

// 2. the user claims its own seat and posts
const seat = await sendTx("user claims its own seat (Seat Manager)", user, [kitIx(phx.smClaimSeat({ market, trader: user.address }))]);
console.log(`2a. seat claimed by the user alone: ${EX(seat)}`);
const post = await sendTx("user posts bid $4.00 x2 + ask $5.00 x3", user, [
  kitIx(phx.placeLimitOrder({ ...accts, trader: user.address, side: phx.Side.Bid, priceInTicks: tick(4), numBaseLots: lots(2n), kind: "postOnly" })),
  kitIx(phx.placeLimitOrder({ ...accts, trader: user.address, side: phx.Side.Ask, priceInTicks: tick(5), numBaseLots: lots(3n), kind: "postOnly" })),
]);
let m = phx.decodeMarket((await getAccount(market))!.data, { depth: Infinity });
console.log(`2b. posted: ${EX(post)}  book bids ${m.book.bids.map((l) => `${l.sizeUnits}@$${Number(l.price) / 1e6}`)} asks ${m.book.asks.map((l) => `${l.sizeUnits}@$${Number(l.price) / 1e6}`)}`);
const myOrders = phx.decodeOrders((await getAccount(market))!.data, { trader: user.address });
console.log(`    my open orders: ${myOrders.map((o) => `${o.side} ${Number(o.size) / 1e6}@$${Number(o.price) / 1e6} #${o.orderSequenceNumber}`).join(", ")}`);
const bid = myOrders.find((o) => o.side === "bid");
if (bid) {
  const c = await sendTx("user cancels its bid by id", user, [kitIx(phx.cancelMultipleOrdersById({ ...accts, trader: user.address, orders: [{ side: phx.Side.Bid, priceInTicks: bid.priceInTicks, orderSequenceNumber: bid.orderSequenceNumber }] }))]);
  console.log(`2c. bid cancelled by id: ${EX(c)}`);
} else {
  const c = await sendTx("user cancels all", user, [kitIx(phx.cancelAllOrders({ ...accts, trader: user.address }))]);
  console.log(`2c. (order ids not decoded) cancel all: ${EX(c)}; re-posting the ask`);
  await sendTx("user re-posts ask", user, [kitIx(phx.placeLimitOrder({ ...accts, trader: user.address, side: phx.Side.Ask, priceInTicks: tick(5), numBaseLots: lots(3n), kind: "postOnly" }))]);
}

// 3. keeper takes 2 of the user's 3 tokens at $5; the user withdraws what landed as free funds
const take = await sendTx("keeper takes 2 @ $5 (IOC)", keeper, [
  kitIx(phx.swap({ ...accts, trader: keeper.address, side: phx.Side.Bid, priceInTicks: tick(5), numBaseLots: lots(2n) })),
]);
m = phx.decodeMarket((await getAccount(market))!.data, { depth: Infinity });
const after = m.traders.find((t) => t.trader === user.address)!;
console.log(`3a. filled against the user's ask: ${EX(take)}  user free quote lots ${after.quoteLotsFree}, base locked lots ${after.baseLotsLocked}`);
const q0 = await tokenBalance(ata(user.address, quote.address));
const wd = await sendTx("user withdraws free funds", user, [kitIx(phx.withdrawFunds({ ...accts, trader: user.address }))]);
const q1 = await tokenBalance(ata(user.address, quote.address));
console.log(`3b. withdrew $${Number(q1 - q0) / 1e6} to the wallet: ${EX(wd)}`);

// 4. admin reclaims, force-cancels the user's remaining ask, evicts, tombstones
const t = await tombstoneMarket({ authority: admin, market, makers: [keeper], label: "proof tombstone" });
console.log(`4. tombstoned, recovered ${(Number(t.recovered) / 1e9).toFixed(4)} SOL to admin`);
for (const [k, s] of Object.entries(t.sigs)) console.log(`   ${k}: ${EX(s)}`);
const b0 = await tokenBalance(ata(user.address, base.address));
console.log(`   user base tokens back in wallet after force-cancel + evict: ${Number(b0) / 1e6}`);

// return the throwaway wallet's SOL
const left = await balance(user.address);
if (left > 10_000n) console.log(`5. SOL back: ${EX(await sendTx("return SOL", user, [transferSol({ from: user.address, to: admin.address, lamports: left - 5_000n })]))}`);
process.exit(0);
