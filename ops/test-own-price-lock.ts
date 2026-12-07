// Devnet proof of "lock at my own price" (Dec 7): an always-true intent (ABOVE $0.01, the lowest
// valid trigger; every posted fix is at least P_MIN = $0.10) with daily=true and the user's price as
// max_price. The keeper fires it once the book can fill at or under that price, and the fill is a
// daily lock. Uses the test wallet on the live dH100 demo month.
//
//   bun ops/test-own-price-lock.ts create <long|short> <max $> [hours]   create one, print its address
//   bun ops/test-own-price-lock.ts status <intent>                       open / gone + wallet position count
//   bun ops/test-own-price-lock.ts cancel <intent>                       cancel_intent (escrow back)
import { address } from "../apps/keeper/src/deps";
import { chainNow, getAccount, loadSigner, sendTx } from "../apps/keeper/src/chain";
import { keyPath } from "../apps/keeper/src/env";
import { fetchConfig, g, gpuPda, seriesOf } from "../apps/keeper/src/embr";
import { ata, createAtaIdempotent } from "../apps/keeper/src/spl";
import { OWN_PRICE_TRIGGER } from "../packages/client/src/intents";

const ALWAYS = Number(OWN_PRICE_TRIGGER); // trigger_value 0 is rejected (check_price wants > 0)
const wallet = await loadSigner(keyPath("test-wallet"));
const cfg = (await fetchConfig())!;
const ownerUsd = address(ata(wallet.address, cfg.usdMint));
const [cmd, a1, a2, a3] = process.argv.slice(2);

if (cmd === "cancel") {
  const sig = await sendTx("cancel_intent", wallet, [
    await g.getCancelIntentInstructionAsync({ owner: wallet, intent: address(a1!), rentPayer: wallet.address, ownerUsd }),
  ]);
  console.log("cancelled", sig);
} else if (cmd === "status") {
  console.log(a1, (await getAccount(a1!)) ? "OPEN (waiting)" : "GONE (executed, cancelled or expired)");
} else if (cmd === "create") {
  const side = a1 === "short" ? 1 : 0;
  const maxPrice = Math.round(Number(a2) * 100) * 10_000; // dollars -> micro, on the $0.01 tick
  const q = BigInt(Math.round(Number(a3 ?? "2") * 1_000_000));
  const demoGpu = await gpuPda("dH100");
  const live = (await seriesOf(demoGpu)).filter((s) => s.data.k < s.data.n).sort((x, y) => x.data.month - y.data.month)[0]!;
  const sideMint = side === 0 ? live.data.longMint : live.data.shortMint;
  const nonce = BigInt(Date.now());
  const [intent] = await g.findIntentPda({ owner: wallet.address, nonce });
  const sig = await sendTx(`create_intent always-true ${a1} <= $${a2} x ${Number(q) / 1e6} h daily`, wallet, [
    createAtaIdempotent({ payer: wallet.address, owner: wallet.address, mint: sideMint }),
    createAtaIdempotent({ payer: wallet.address, owner: wallet.address, mint: cfg.usdMint }),
    await g.getCreateIntentInstructionAsync({
      owner: wallet, rentPayer: wallet, gpuIndex: address(demoGpu), series: address(live.address), ownerUsd,
      nonce, positionNonce: nonce + 1n, side, q, triggerKind: 0, triggerValue: ALWAYS, maxPrice,
      daily: true, expiry: BigInt((await chainNow()) + 30 * 86_400),
    }),
  ]);
  console.log(JSON.stringify({ intent, series: live.address, side: a1, maxPrice, q: String(q), sig }));
} else {
  console.log("usage: create <long|short> <max $> [hours] | status <intent> | cancel <intent>");
}
process.exit(0);
