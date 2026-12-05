// Devnet proof of the daily-pay path with a throwaway test wallet (~/.config/embr/keys/test-wallet.json):
//   1. faucet drip (operator = faucet-op pays fee + rent): 10_000 tUSD + 0.02 SOL
//   2. a Phoenix buy of 1 Long from the keeper's asks (built with @embr/phoenix) -> stream_out (daily)
//   3. mint_pair 5 -> stream_out 5 Short (daily)
//   4. wait for the keeper's crank: claim_many must raise each position's `paid` and the wallet balance
//
//   bun ops/test-claim.ts [--month <index>] [--no-buy] [--wait-secs 1500]
import { address, math, phx } from "../apps/keeper/src/deps";
import { chainNow, getAccount, loadSigner, sendTx, sleep, tokenBalance } from "../apps/keeper/src/chain";
import { keyPath } from "../apps/keeper/src/env";
import { fetchConfig, fetchGpu, fetchSeries, g, gpuPda, kitIx, positionPda, seriesOf } from "../apps/keeper/src/embr";
import { ata, createAtaIdempotent } from "../apps/keeper/src/spl";
import { updateBook } from "../apps/keeper/src/addresses";
import { existsSync, chmodSync } from "node:fs";

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const WAIT = Number(arg("--wait-secs") ?? 1500);
const usd = (x: bigint) => `$${(Number(x) / 1e6).toFixed(6)}`;

const p = keyPath("test-wallet");
if (!existsSync(p)) {
  const r = Bun.spawnSync(["solana-keygen", "new", "--no-bip39-passphrase", "--silent", "--outfile", p]);
  if (r.exitCode !== 0) throw new Error("keygen failed");
}
chmodSync(p, 0o600);
const wallet = await loadSigner(p);
const faucetOp = await loadSigner(keyPath("faucet-op"));
const cfg = (await fetchConfig())!;
const usdMint = cfg.usdMint;
const W = wallet.address;
const sigs: Record<string, string> = {};
console.log(`test wallet ${W}`);

// 1. faucet
const walletUsd = ata(W, usdMint);
if ((await tokenBalance(walletUsd)) < 1_000_000_000n) {
  sigs.faucet = await sendTx("faucet drip", faucetOp, [
    await g.getFaucetInstructionAsync({ operator: faucetOp, rentPayer: faucetOp, recipient: address(W), usdMint: address(usdMint) }),
  ]);
}
console.log(`  tUSD ${usd(await tokenBalance(walletUsd))}`);

// pick the demo series (latest unfinished month with markets)
const demoGpu = await gpuPda("dH100");
const gi = (await fetchGpu("dH100"))!;
const all = (await seriesOf(demoGpu)).filter((s) => s.data.k < s.data.n).sort((a, b) => a.data.month - b.data.month);
const want = arg("--month") ? Number(arg("--month")) : undefined;
const pick = all.find((s) => (want ? s.data.month === want : s.data.longMarket !== "11111111111111111111111111111111")) ?? all[0];
if (!pick) throw new Error("no live demo series yet");
const series = pick.address;
const s = pick.data;
console.log(`  series ${series} month ${s.month} k ${s.k}/${s.n} floor ${usd(BigInt(s.floor))} cap ${usd(BigInt(s.cap))}`);
const nonceBase = BigInt(Date.now());
const positions: string[] = [];

// 2. Phoenix buy 1 Long at the best ask (keeper quotes), then stream it out daily
if (!process.argv.includes("--no-buy") && s.longMarket !== "11111111111111111111111111111111") {
  const acct = (await getAccount(s.longMarket))!;
  const m = phx.decodeMarket(acct.data, { depth: 5, unixTimestamp: BigInt(await chainNow()) });
  const best = m.book.bestAsk;
  if (best) {
    const q = 1_000_000n;
    const buy = phx.buildUserBuy({ market: s.longMarket, header: m.header, takerFeeBps: m.market.takerFeeBps, trader: W, q, p: best });
    const nonce = nonceBase;
    const pos = await positionPda(series, W, nonce);
    sigs.phoenix_buy_stream = await sendTx(`Phoenix buy 1 Long <= ${usd(best)} + stream_out`, wallet, [
      createAtaIdempotent({ payer: W, owner: W, mint: s.longMint }),
      kitIx(buy.instruction),
      await g.getStreamOutInstructionAsync({
        owner: wallet, rentPayer: wallet, gpuIndex: address(demoGpu), series: address(series), sideMint: address(s.longMint),
        ownerTok: address(ata(W, s.longMint)), position: pos, payeeUsd: address(walletUsd), side: 0, q, payee: address(W), nonce,
      }),
    ]);
    positions.push(pos);
  } else console.log("  no ask on the Long book yet; skipping the Phoenix buy");
}

// 3. mint_pair 5 + stream_out 5 Short
{
  const q = 5_000_000n;
  const nonce = nonceBase + 1n;
  const pos = await positionPda(series, W, nonce);
  sigs.mint_pair_stream_short = await sendTx("mint_pair 5 + stream_out 5 Short", wallet, [
    createAtaIdempotent({ payer: W, owner: W, mint: s.longMint }),
    createAtaIdempotent({ payer: W, owner: W, mint: s.shortMint }),
    await g.getMintPairInstructionAsync({
      owner: wallet, series: address(series), longMint: address(s.longMint), shortMint: address(s.shortMint),
      ownerUsd: address(walletUsd), ownerLong: address(ata(W, s.longMint)), ownerShort: address(ata(W, s.shortMint)), q,
    }),
    await g.getStreamOutInstructionAsync({
      owner: wallet, rentPayer: wallet, gpuIndex: address(demoGpu), series: address(series), sideMint: address(s.shortMint),
      ownerTok: address(ata(W, s.shortMint)), position: pos, payeeUsd: address(walletUsd), side: 1, q, payee: address(W), nonce,
    }),
  ]);
  positions.push(pos);
}
updateBook((b) => ((b as any).testWallet = { wallet: W, series, positions, sigs }));

// 4. wait for the crank
const dec = g.getPositionDecoder();
const read = async () => Promise.all(positions.map(async (p) => dec.decode((await getAccount(p))!.data)));
const start = await read();
const bal0 = await tokenBalance(walletUsd);
console.log(`  positions ${positions.join(", ")}; paid now ${start.map((x) => usd(x.paid)).join(", ")}; wallet ${usd(bal0)}`);
const t0 = Date.now();
for (;;) {
  await sleep(15_000);
  const cur = await read();
  if (cur.some((c, i) => c.paid > start[i]!.paid)) {
    const bal = await tokenBalance(walletUsd);
    const ser = (await fetchSeries(series))!;
    console.log(`  CLAIMED by the crank at k=${ser.k}: paid ${cur.map((x) => usd(x.paid)).join(", ")} (was ${start.map((x) => usd(x.paid)).join(", ")}); wallet ${usd(bal0)} -> ${usd(bal)}`);
    for (const [i, c] of cur.entries()) {
      const st = math.seriesMath({ n: ser.n, floor: ser.floor, cap: ser.cap, k: ser.k, s: ser.s, lastX: ser.lastX });
      console.log(`    ${positions[i]}: owed now ${usd(math.owed(st, c.side, c.q))}, paid ${usd(c.paid)} (side ${c.side ? "Short" : "Long"}, q ${Number(c.q) / 1e6})`);
    }
    break;
  }
  if (Date.now() - t0 > WAIT * 1000) {
    console.log("  timed out waiting for the crank");
    break;
  }
}
void gi;
process.exit(0);
