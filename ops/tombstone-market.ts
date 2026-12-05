// Tombstone a Phoenix market whose authority is the embr admin, recovering its rent
// (docs/PHOENIX.md section 8): makers we hold cancel + withdraw, the authority retires and evicts
// every registered trader, then Paused -> Closed -> Tombstoned with the lamports to the admin.
//
//   bun ops/tombstone-market.ts <market> [<market> ...]
//   default: the Dec 5 proof market EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V
import { loadSigner } from "../apps/keeper/src/chain";
import { keyPath } from "../apps/keeper/src/env";
import { tombstoneMarket } from "../apps/keeper/src/markets";
import { updateBook } from "../apps/keeper/src/addresses";

const markets = process.argv.slice(2).length ? process.argv.slice(2) : ["EaRhxJPJ76Q6DmQqfoGFURp5UUsWu69VFz9fMim7iH9V"];
const admin = await loadSigner(keyPath("embr-admin-devnet"));
const keeper = await loadSigner(keyPath("keeper"));
for (const market of markets) {
  const r = await tombstoneMarket({ authority: admin, market, makers: [admin, keeper], label: `tombstone ${market.slice(0, 6)}` });
  console.log(`${market}: recovered ${(Number(r.recovered) / 1e9).toFixed(6)} SOL (net of fees)`, r.sigs);
  if (Object.keys(r.sigs).length) {
    updateBook((b) => {
      b.tombstoned ??= {};
      b.tombstoned[market] = { sigs: r.sigs, recoveredLamports: r.recovered.toString() };
    });
  }
}
process.exit(0);
