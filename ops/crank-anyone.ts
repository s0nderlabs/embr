// Anyone can crank: claim_many for every open position with claimable >= $0.01 on every series
// of every registered index, paid by any funded key. Payouts go to each position's stored payee.
//
//   bun ops/crank-anyone.ts [--key <path to a funded keypair>] [--min 10000]
import { Keeper } from "../apps/keeper/src/keeper";
import { chainNow } from "../apps/keeper/src/chain";
import { keeperEnv, keyPath } from "../apps/keeper/src/env";

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const env = keeperEnv();
env.keeperKey = arg("--key") ?? process.env.EMBR_CRANK_KEY ?? keyPath("keeper");
env.adminKey = "/nonexistent"; // never needs the admin
env.roles = new Set(["crank"]);
if (arg("--min")) env.minClaim = BigInt(arg("--min")!);
const k = new Keeper(env);
await k.init();
const now = await chainNow();
const live = await k.liveSeries();
let n = 0;
for (const s of live) {
  const sigs = await k.safe("crank", () => k.crankSeries(s, now), [] as string[]);
  n += sigs.length;
}
console.log(`crank-anyone: ${live.length} series checked, ${n} claim_many transaction(s)`);
process.exit(0);
