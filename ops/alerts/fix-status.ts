#!/usr/bin/env bun
// Which real GPUs have their fix for a day on-chain? Used by the CRE launchd wrapper to decide
// whether to retry. Prints one line per GPU: "<gpu> <day> posted|missing|before-first-day <writer>".
//
//   bun ops/alerts/fix-status.ts [--day YYYY-MM-DD]     (default: yesterday UTC)
// Exit 0 when every GPU is posted (or the day is before its first day), 3 when any is missing.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gpuIndexAddress, makeRpc, readIndex } from "../../apps/reader/src/chain";
import { rpcUrl } from "../../apps/reader/src/config";

const REPO = resolve(import.meta.dir, "..", "..");
const cfg = JSON.parse(readFileSync(join(import.meta.dir, "config.json"), "utf8")) as { realGpus: string[] };
const addrs = JSON.parse(readFileSync(process.env.EMBR_ADDRESSES ?? join(REPO, "ops", "addresses.devnet.json"), "utf8")) as {
  gpus: Record<string, { address: string }>;
};
const i = process.argv.indexOf("--day");
const dayS = i >= 0 ? process.argv[i + 1]! : new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const day = Math.floor(Date.parse(`${dayS}T00:00:00Z`) / 86_400_000);
const rpc = makeRpc(rpcUrl());
let missing = 0;
for (const g of cfg.realGpus) {
  const st = await readIndex(rpc, await gpuIndexAddress(g, addrs.gpus[g]?.address));
  if (!st) {
    console.log(`${g} ${dayS} missing no-account`);
    missing++;
    continue;
  }
  if (day < st.firstDay) {
    console.log(`${g} ${dayS} before-first-day -`);
    continue;
  }
  if (st.nextDay > day) {
    const s = st.raw.ring[day % st.raw.ring.length];
    const writer = s && s.day === day ? (s.flags & 2 ? "cre" : s.status === 3 ? "carried" : "poster") : "?";
    console.log(`${g} ${dayS} posted ${writer}`);
  } else {
    console.log(`${g} ${dayS} missing next_day=${st.nextDay}`);
    missing++;
  }
}
process.exit(missing > 0 ? 3 : 0);
