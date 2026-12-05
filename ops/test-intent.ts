// Devnet check of the keeper's intent executor: the test wallet creates a daily Long intent that
// triggers on the next fix (ABOVE $1.00), max $4.50 per token, 1 token, expiry in 2 hours.
// Until lane A lands the Phoenix CPI, execute_intent returns NotImplemented and the keeper backs off.
//
//   bun ops/test-intent.ts [--cancel <intent address>]
import { address } from "../apps/keeper/src/deps";
import { chainNow, loadSigner, sendTx } from "../apps/keeper/src/chain";
import { keyPath } from "../apps/keeper/src/env";
import { fetchConfig, fetchSeries, g, gpuPda, seriesOf } from "../apps/keeper/src/embr";
import { ata } from "../apps/keeper/src/spl";
import { updateBook } from "../apps/keeper/src/addresses";

const wallet = await loadSigner(keyPath("test-wallet"));
const cfg = (await fetchConfig())!;
const ownerUsd = address(ata(wallet.address, cfg.usdMint));
const cancelAt = process.argv.indexOf("--cancel");
if (cancelAt >= 0) {
  const intent = process.argv[cancelAt + 1]!;
  const sig = await sendTx("cancel_intent", wallet, [
    await g.getCancelIntentInstructionAsync({ owner: wallet, intent: address(intent), rentPayer: wallet.address, ownerUsd }),
  ]);
  console.log("cancelled", sig);
  process.exit(0);
}
const demoGpu = await gpuPda("dH100");
const live = (await seriesOf(demoGpu)).filter((s) => s.data.k < s.data.n).sort((a, b) => a.data.month - b.data.month)[0]!;
const nonce = BigInt(Date.now());
const [intent] = await g.findIntentPda({ owner: wallet.address, nonce });
const sig = await sendTx("create_intent (ABOVE $1.00, buy 1 Long <= $4.50, daily)", wallet, [
  await g.getCreateIntentInstructionAsync({
    owner: wallet, rentPayer: wallet, gpuIndex: address(demoGpu), series: address(live.address), ownerUsd,
    nonce, positionNonce: nonce + 7n, side: 0, q: 1_000_000n, triggerKind: 0, triggerValue: 1_000_000, maxPrice: 4_500_000,
    daily: true, expiry: BigInt((await chainNow()) + 7200),
  }),
]);
console.log(`intent ${intent} on series ${live.address}`);
updateBook((b) => ((b as any).testIntent = { intent, series: live.address, create: sig }));
void fetchSeries;
process.exit(0);
