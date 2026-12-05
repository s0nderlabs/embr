// Keeper-down drill: with the keeper stopped, a brand-new key (funded with a little SOL and nothing
// else) keeps the demo market alive on its own:
//   1. waits until the demo index's next day is past its grace period, then carries it (carry_fix:
//      anyone may, the price repeats the last value and is marked CARRIED);
//   2. pays every claimable position (claim_many, via ops/crank-anyone.ts with the fresh key);
//   3. returns the fresh key's SOL to the funder.
// Stop the keeper before running this, restart it after. Explorer links are printed.
//
//   bun ops/drill-keeper-down.ts [--funder <keypair path>] [--gpu-index <address>]
//
// Devnet only. Never prints a secret: the fresh key lives in a 600 file under the state dir.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { address, createKeyPairFromPrivateKeyBytes, createKeyPairSignerFromBytes, getAddressEncoder, getAddressFromPublicKey } from "../apps/keeper/node_modules/@solana/kit";
import { transferSol } from "../apps/keeper/src/spl";
import { getCarryFixInstruction } from "../packages/client/src/generated/instructions/carryFix";
import { getGpuIndexDecoder } from "../packages/client/src/generated/accounts/gpuIndex";
import { balance, chainNow, getAccount, loadSigner, sendTx, sleep } from "../apps/keeper/src/chain";
import { keyPath } from "../apps/keeper/src/env";

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const EXPLORER = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const GPU_INDEX = arg("--gpu-index") ?? "CfbiaHcLXLAj84gwc3fNkQPDg5TzgXYM17wrVP14wiqT"; // dH100
const FUND = 20_000_000n; // 0.02 SOL

const funder = await loadSigner(arg("--funder") ?? keyPath("embr-admin-devnet"));

// fresh key, kept in a 600 file so crank-anyone can load it
const seed = crypto.getRandomValues(new Uint8Array(32));
const kp = await createKeyPairFromPrivateKeyBytes(seed, true);
const pub = getAddressEncoder().encode(await getAddressFromPublicKey(kp.publicKey));
const bytes = new Uint8Array(64);
bytes.set(seed, 0);
bytes.set(pub as unknown as ArrayLike<number>, 32);
const fresh = await createKeyPairSignerFromBytes(bytes);
// Outside the repo on purpose (the keeper STATE_DIR defaults to ops/ on a Mac): a secret key must
// never sit in the working tree where a commit could pick it up.
const dir = process.env.EMBR_DRILL_DIR ?? join(homedir(), ".local/state/embr/drill");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const freshPath = join(dir, `fresh-${fresh.address}.json`);
writeFileSync(freshPath, JSON.stringify(Array.from(bytes)), { mode: 0o600, flag: "wx" });
chmodSync(freshPath, 0o600);
bytes.fill(0);
seed.fill(0);
console.log(`fresh key ${fresh.address} (never used before)`);

const fundSig = await sendTx("fund fresh key", funder, [transferSol({ from: funder.address, to: fresh.address, lamports: FUND })]);
console.log(`0. funded 0.02 SOL: ${EXPLORER(fundSig)}`);

let failed: string | null = null;
try {
  // 1. carry the next day once its grace is over
  const readIndex = async () => getGpuIndexDecoder().decode((await getAccount(GPU_INDEX))!.data);
  let g = await readIndex();
  const day = g.nextDay;
  const dayStart = (d: number) => Number(g.epochTs) + (d - g.epochDay) * g.daySecs;
  const openAt = dayStart(day + 1) + g.graceSecs;
  for (;;) {
    const now = await chainNow();
    g = await readIndex();
    if (g.nextDay !== day) {
      console.log(`day ${day} was posted by someone else meanwhile (is the keeper really stopped?)`);
      throw new Error("day posted by someone else");
    }
    if (now >= openAt) break;
    process.stdout.write(`   waiting ${openAt - now} s for day ${day}'s grace to end\r`);
    await sleep(Math.min(20_000, (openAt - now) * 1000 + 2_000));
  }
  const carrySig = await sendTx(`carry_fix day ${day}`, fresh, [getCarryFixInstruction({ caller: fresh, gpuIndex: address(GPU_INDEX), day })]);
  g = await readIndex();
  const slot = g.ring[day % g.ring.length]!;
  console.log(`\n1. carried day ${day} (status ${slot.status}, value ${slot.value}, next_day now ${g.nextDay}): ${EXPLORER(carrySig)}`);

  // 2. pay every claimable position with the fresh key
  const crank = spawnSync("bun", ["ops/crank-anyone.ts", "--key", freshPath], { encoding: "utf8" });
  if (crank.error || crank.status !== 0) failed = `crank-anyone did not finish (status ${crank.status}, ${crank.error?.message ?? crank.signal ?? "no error"})`;
  const lines = `${crank.stdout}\n${crank.stderr}`.split("\n").filter((l) => /claim_many|crank-anyone:/.test(l));
  console.log(`2. crank-anyone with the fresh key:\n${lines.map((l) => `   ${l}`).join("\n")}`);
} catch (e) {
  failed = `${(e as Error).message ?? e}`;
  console.log(`drill step failed: ${failed}`);
} finally {
  // 3. return what is left, whatever happened above
  const left = await balance(fresh.address);
  if (left > 10_000n) {
    const backSig = await sendTx("return SOL", fresh, [transferSol({ from: fresh.address, to: funder.address, lamports: left - 5_000n })]);
    console.log(`3. returned ${Number(left - 5_000n) / 1e9} SOL: ${EXPLORER(backSig)}`);
  }
}
process.exit(failed ? 1 : 0);
