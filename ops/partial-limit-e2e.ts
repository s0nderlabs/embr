// A crossing limit buy bigger than the best ask level, live on devnet (Dec 7): Phoenix should take
// what sells at or under the price and rest the remainder as an order. Throwaway wallet:
//   1. faucet (10,000 tUSD) + SOL for the seat;
//   2. placeLimit buy, postOnly:false, price = best ask, q = that level's size + 10 tokens;
//   3. read where everything landed: wallet tokens, /v1/orders (the resting rest), the seat's
//      unsettled fills (what the Withdraw button shows);
//   4. cancelLimit (cancel + withdraw): the taken tokens and the unspent escrow reach the wallet;
//   5. leftover SOL back to the keeper.
//
//   bun ops/partial-limit-e2e.ts [<series>]     (default: the first open-book non-demo series)
import { cancelLimit, createApi, createEmbrRpc, placeLimit, generateKeyPairSigner, ata } from "./e2e/deps";
import { balance, loadSigner, sendTx, sleep, tokenBalance } from "../apps/keeper/src/chain";
import { keyPath, rpcUrl } from "../apps/keeper/src/env";
import { transferSol } from "../apps/keeper/src/spl";

const EX = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const api = createApi({ baseUrl: process.env.EMBR_API ?? "https://api.embr.s0nderlabs.com" });
const rpc = createEmbrRpc({ rpcUrl: rpcUrl() });
const keeper = await loadSigner(keyPath("keeper"));
const tok = (x: bigint | string) => Number(x) / 1e6;

let series = process.argv[2];
if (!series) {
  for (const s of await api.series()) {
    if (s.status === "final" || s.gpu.startsWith("d")) continue;
    if ((await api.book(s.address, "long")).openBook) { series = s.address; break; }
  }
}
if (!series) throw new Error("no open-book series");
const item = await api.seriesDetail(series);
const user = await generateKeyPairSigner();
console.log(`series ${series} (${item.label}), throwaway wallet ${user.address}`);
const drip = await api.faucet({ wallet: user.address });
if (!("signature" in drip)) throw new Error(`faucet refused: ${JSON.stringify(drip)}`);
console.log(`1. faucet: ${EX(drip.signature)}`);
await sendTx("SOL for the seat", keeper, [transferSol({ from: keeper.address, to: user.address, lamports: 20_000_000n })]);
const ctx = { rpc, signer: user };
const wTok = () => tokenBalance(ata(user.address, item.longMint));
const wUsd = async () => tokenBalance(ata(user.address, (await api.config()).usdMint));

let failed: string | null = null;
try {
  const book = await api.book(series, "long");
  const lvl = book.asks[0]!;
  const price = BigInt(lvl.price), size = BigInt(lvl.size), q = size + 10_000_000n;
  const usd0 = await wUsd();
  const r = await placeLimit(ctx, { series, side: "long", way: "buy", q, price, postOnly: false });
  console.log(`2. limit buy ${tok(q)} @ $${tok(price)} (best ask holds ${tok(size)}): ${EX(r.signature)}`);
  const usd1 = await wUsd();
  console.log(`   tUSD left the wallet: $${tok(usd0 - usd1)} (take ${tok(size)} x $${tok(price)} = $${tok((size * price) / 1_000_000n)} + rest escrow ${tok(10_000_000n)} x $${tok(price)})`);
  let mine: { id: string; q: string; price: string } | undefined, unsettled: unknown;
  for (let i = 0; i < 12 && !mine; i++) {
    await sleep(5_000);
    const o = await api.orders(user.address);
    mine = o.orders.find((x) => x.series === series && x.way === "buy");
    unsettled = o.unsettled;
  }
  console.log(`3. wallet Long tokens now ${tok(await wTok())}; /v1/orders resting: ${mine ? `${tok(mine.q)} @ $${tok(mine.price)} (${mine.id})` : "NONE"}; unsettled: ${JSON.stringify(unsettled)}`);
  if (!mine) throw new Error("the remainder did not rest");
  if (BigInt(mine.q) !== 10_000_000n) throw new Error(`expected 10 resting, got ${tok(mine.q)}`);
  const c = await cancelLimit(ctx, { series, side: "long", orders: [mine.id] });
  console.log(`4. cancel + withdraw: ${EX(c.signature)}; wallet Long ${tok(await wTok())}, tUSD spent net $${tok(usd0 - (await wUsd()))}`);
  if ((await wTok()) !== size) throw new Error(`expected ${tok(size)} Long in the wallet after withdraw`);
} catch (e) {
  failed = (e as Error).message;
  console.log(`FAILED: ${failed}`);
} finally {
  const left = await balance(user.address);
  if (left > 10_000n) console.log(`5. SOL back: ${EX(await sendTx("return SOL", user, [transferSol({ from: user.address, to: keeper.address, lamports: left - 5_000n })]))}`);
}
process.exit(failed ? 1 : 0);
