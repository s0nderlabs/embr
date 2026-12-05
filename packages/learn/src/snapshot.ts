// Rebuild the bundled fallback (fixtures/compute-chain.json) from the saved Phoenix sample in
// test/fixtures. The fallback is pinned to that sample by a test, so it is only ever rebuilt
// from it. To refresh the fallback, replace the two sample files with new Phoenix responses,
// run this, and update the hard-coded numbers in test/phoenix.test.ts.
//
// Usage: bun run snapshot           rebuild fixtures/compute-chain.json from the sample
//        bun run snapshot --live    print today's live strip to stdout (writes nothing)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildComputeChain, fetchComputeChainLive, type PhoenixStatsLatest } from "./phoenix";

const root = join(import.meta.dir, "..");

if (process.argv.includes("--live")) {
  console.log(JSON.stringify(await fetchComputeChainLive(), null, 2));
} else {
  const stats: PhoenixStatsLatest = JSON.parse(
    readFileSync(join(root, "test/fixtures/phoenix-stats-latest.sample.json"), "utf8"),
  );
  // No calendar input: the fallback carries prices only. Its open/closed state is set from
  // the clock when it is served (computeChainFixture), so the file holds no dated note.
  const built = buildComputeChain(stats, [], 0);
  const data = { ...built, marketOpen: false };
  const out = join(root, "fixtures/compute-chain.json");
  writeFileSync(out, JSON.stringify(data, null, 2) + "\n");
  console.log(`wrote ${out} (asOf ${data.asOf}, ${data.markets.length} markets)`);
}
