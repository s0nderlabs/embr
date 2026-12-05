// Record real devnet state for the live tests: every embr program account, every Phoenix market
// the series point at, and the newest program transactions. Output (no secrets, public chain
// data only): apps/api/test/fixtures/live/devnet-accounts.json and devnet-txs.json.
//   bun run --cwd apps/api record:live [--txs 40] [--name devnet]   (writes <name>-accounts.json, <name>-txs.json)
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeProgramAccounts } from "./chain";
import { loadEnv, redactUrl } from "./env";
import { Rpc } from "./rpc";

const OUT = join(import.meta.dir, "../../test/fixtures/live");

if (import.meta.main) {
  const env = loadEnv();
  const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
  const nTx = Number(arg("--txs") ?? 40);
  const name = arg("--name") ?? "devnet";
  const rpc = new Rpc({ url: env.rpcUrl, fallbackUrl: env.rpcFallbackUrl });
  const slot = await rpc.getSlot();
  const accounts = await rpc.getProgramAccounts(env.programId);
  const snap = decodeProgramAccounts(accounts);
  const markets = snap.series.flatMap((s) => [s.longMarket, s.shortMarket]).filter((m): m is string => !!m);
  const marketAccs = markets.length ? await rpc.getMultipleAccounts(markets) : [];
  const enc = (a: { pubkey: string; data: Uint8Array; owner: string; lamports: bigint }) => ({ pubkey: a.pubkey, owner: a.owner, lamports: a.lamports.toString(), data: Buffer.from(a.data).toString("base64") });
  writeFileSync(
    join(OUT, `${name}-accounts.json`),
    `${JSON.stringify({ recordedAt: new Date().toISOString(), slot, programId: env.programId, accounts: accounts.map(enc), markets: marketAccs.filter((a): a is NonNullable<typeof a> => !!a).map(enc) }, null, 1)}\n`,
  );
  const sigs = await rpc.getSignaturesForAddress(env.programId, { limit: nTx });
  const txs = [];
  for (const s of sigs) {
    const tx = await rpc.getTransaction(s.signature);
    if (tx) txs.push(tx);
  }
  writeFileSync(join(OUT, `${name}-txs.json`), `${JSON.stringify({ recordedAt: new Date().toISOString(), txs }, null, 1)}\n`);
  console.log(`recorded from ${redactUrl(env.rpcUrl)} at slot ${slot}: ${accounts.length} program accounts (${snap.gpus.length} gpus, ${snap.series.length} series, ${snap.positions.length} positions), ${marketAccs.length} markets, ${txs.length} txs`);
}
