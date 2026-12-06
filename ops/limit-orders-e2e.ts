// Limit orders end to end on devnet through @embr/client and the live API, with a throwaway
// wallet on an open-book series (default: the first series whose Long market is open):
//   1. the API faucet funds the wallet (10,000 tUSD + a little SOL; topped up from the keeper);
//   2. placeLimit: a post-only buy $0.20 under the best ask (claims the wallet's seat too);
//   3. GET /v1/orders lists it (API refresh up to ~60 s), with its id;
//   4. cancelLimit by that id (cancel + withdraw in one tx);
//   5. placeLimit with postOnly:false at the best ask: it takes from the keeper's ask at once;
//   6. withdrawFills moves the tokens from the market to the wallet;
//   7. the wallet's leftover SOL goes back to the keeper.
//
//   bun ops/limit-orders-e2e.ts [<series>]
import { cancelLimit, createApi, createEmbrRpc, placeLimit, withdrawFills, generateKeyPairSigner, ata } from "./e2e/deps";
import { balance, loadSigner, sendTx, sleep, tokenBalance } from "../apps/keeper/src/chain";
import { keyPath, rpcUrl } from "../apps/keeper/src/env";
import { transferSol } from "../apps/keeper/src/spl";

const EX = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const API = process.env.EMBR_API ?? "https://api.embr.s0nderlabs.com";
const api = createApi({ baseUrl: API });
const rpc = createEmbrRpc({ rpcUrl: rpcUrl() });
const keeper = await loadSigner(keyPath("keeper"));

let series = process.argv[2];
if (!series) {
  for (const s of await api.series()) {
    if (s.status === "final") continue;
    if ((await api.book(s.address, "long")).openBook) {
      series = s.address;
      break;
    }
  }
}
if (!series) throw new Error("no open-book series found (list one with ops/list-month.ts)");
const item = await api.seriesDetail(series);
console.log(`series ${series} (${item.label})`);

const user = await generateKeyPairSigner();
console.log(`throwaway wallet ${user.address}`);
const drip = await api.faucet({ wallet: user.address });
if (!("signature" in drip)) throw new Error(`faucet refused: ${JSON.stringify(drip)}`);
console.log(`1. faucet: ${EX(drip.signature)}`);
await sendTx("top up SOL for the seat", keeper, [transferSol({ from: keeper.address, to: user.address, lamports: 20_000_000n })]);
const ctx = { rpc, signer: user };

let failed: string | null = null;
try {
  const book = await api.book(series, "long");
  const bestAsk = BigInt(book.asks[0]!.price);
  const bid = bestAsk - 200_000n - (bestAsk % 10_000n);
  const placed = await placeLimit(ctx, { series, side: "long", way: "buy", q: 1_000_000n, price: bid });
  console.log(`2. resting buy 1 @ $${Number(bid) / 1e6} (seat claimed in the same tx): ${EX(placed.signature)}`);

  let id: string | undefined;
  for (let i = 0; i < 12 && !id; i++) {
    await sleep(5_000);
    id = (await api.orders(user.address)).orders.find((o) => o.series === series && o.way === "buy")?.id;
  }
  if (!id) throw new Error("GET /v1/orders never listed the order");
  console.log(`3. /v1/orders lists it as ${id}`);

  const c = await cancelLimit(ctx, { series, side: "long", orders: [id] });
  console.log(`4. cancelled by id (+ withdraw): ${EX(c.signature)}`);

  const ask = BigInt((await api.book(series, "long")).asks[0]!.price);
  const t0 = await tokenBalance(ata(user.address, item.longMint));
  const take = await placeLimit(ctx, { series, side: "long", way: "buy", q: 1_000_000n, price: ask, postOnly: false });
  console.log(`5. limit buy at the ask (takes at once): ${EX(take.signature)}`);
  const w = await withdrawFills(ctx, { series, side: "long" });
  const t1 = await tokenBalance(ata(user.address, item.longMint));
  console.log(`6. withdrew fills: ${EX(w.signature)}  Long tokens in wallet ${Number(t0) / 1e6} -> ${Number(t1) / 1e6}`);
  if (t1 - t0 !== 1_000_000n) throw new Error(`expected +1 token, got ${t1 - t0}`);
} catch (e) {
  failed = (e as Error).message;
  console.log(`FAILED: ${failed}`);
} finally {
  const left = await balance(user.address);
  if (left > 10_000n) console.log(`7. SOL back: ${EX(await sendTx("return SOL", user, [transferSol({ from: user.address, to: keeper.address, lamports: left - 5_000n })]))}`);
}
process.exit(failed ? 1 : 0);
