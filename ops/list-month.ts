// List one month of a GPU index with open-book Phoenix markets, the same steps the keeper runs for
// demo months (apps/keeper/src/keeper.ts ensureDemoMonth): two fresh mints + list_series in one
// transaction (keeper pays), then a Long and a Short market (admin authority, keeper as maker,
// handed to the Phoenix Seat Manager so anyone can post limit orders), then set_markets. Safe to
// re-run: every step checks what already exists. The running keeper then quotes the new series.
//
//   bun ops/list-month.ts <gpuId> <YYYY-MM>       e.g. bun ops/list-month.ts H100 2027-01
//
// A real index lists a SEEDED month only after its first real fix (has_first), so run it after the
// daily fix posts. Explorer links are printed.
import { address, type Instruction } from "../apps/keeper/node_modules/@solana/kit";
import { updateBook } from "../apps/keeper/src/addresses";
import { getAccounts, loadSigner, rentExempt, sendTx } from "../apps/keeper/src/chain";
import { mintSeed } from "../apps/keeper/src/demo";
import { fetchConfig, fetchSeries, g, gpuPda, seriesPda } from "../apps/keeper/src/embr";
import { keyPath } from "../apps/keeper/src/env";
import { ensureMarket, marketSeed } from "../apps/keeper/src/markets";
import { createAccountWithSeed, decodeMint, initializeMint2, MINT_SIZE, seededAddress, TOKEN_PROGRAM } from "../apps/keeper/src/spl";

const EX = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const DEFAULT_KEY = "11111111111111111111111111111111";
const [gpuId, ym] = process.argv.slice(2);
if (!gpuId || !ym || !/^\d{4}-\d{2}$/.test(ym)) {
  console.error("usage: bun ops/list-month.ts <gpuId> <YYYY-MM>");
  process.exit(2);
}
const month = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1;
const admin = await loadSigner(keyPath("embr-admin-devnet"));
const keeper = await loadSigner(keyPath("keeper"));
const cfg = await fetchConfig();
if (!cfg) throw new Error("embr Config not found");
const gpu = await gpuPda(gpuId);
const series = await seriesPda(gpu, month);
const longSeed = mintSeed(gpuId, month, "L");
const shortSeed = mintSeed(gpuId, month, "S");
const longMint = await seededAddress(keeper.address, longSeed, TOKEN_PROGRAM);
const shortMint = await seededAddress(keeper.address, shortSeed, TOKEN_PROGRAM);
const sigs: Record<string, string> = {};
const label = `${gpuId} ${ym}`;

let s = await fetchSeries(series);
if (!s) {
  const [lm, sm] = await getAccounts([longMint, shortMint]);
  const rent = await rentExempt(MINT_SIZE);
  const ixs: Instruction[] = [];
  for (const [m, seed, acct] of [[longMint, longSeed, lm], [shortMint, shortSeed, sm]] as const) {
    if (acct) {
      const mi = decodeMint(acct.data);
      if (mi.mintAuthority !== series || mi.supply !== 0n) throw new Error(`${label}: mint ${m} exists but is not fresh`);
      continue;
    }
    ixs.push(
      createAccountWithSeed({ payer: keeper.address, newAccount: m, base: keeper.address, seed, lamports: rent, space: MINT_SIZE, owner: TOKEN_PROGRAM }),
      initializeMint2({ mint: m, decimals: 6, mintAuthority: series, freezeAuthority: null }),
    );
  }
  ixs.push(
    await g.getListSeriesInstructionAsync({
      rentPayer: keeper,
      gpuIndex: address(gpu),
      series: address(series),
      longMint: address(longMint),
      shortMint: address(shortMint),
      usdMint: address(cfg.usdMint),
      month,
    }),
  );
  sigs.list = await sendTx(`list_series ${label}`, keeper, ixs);
  console.log(`listed ${label}: ${series} ${EX(sigs.list)}`);
  s = await fetchSeries(series);
} else {
  console.log(`${label}: series ${series} already listed`);
}
if (!s) throw new Error(`${label}: series missing after list`);

if (String(s.longMarket) === DEFAULT_KEY || String(s.shortMarket) === DEFAULT_KEY) {
  const L = await ensureMarket({ authority: admin, maker: keeper.address, baseMint: longMint, quoteMint: cfg.usdMint, seed: marketSeed(gpuId, month, "L"), label: `${label} Long` });
  const S = await ensureMarket({ authority: admin, maker: keeper.address, baseMint: shortMint, quoteMint: cfg.usdMint, seed: marketSeed(gpuId, month, "S"), label: `${label} Short` });
  for (const [k, v] of Object.entries(L.sigs)) sigs[`long_${k}`] = v;
  for (const [k, v] of Object.entries(S.sigs)) sigs[`short_${k}`] = v;
  sigs.set_markets = await sendTx(`set_markets ${label}`, admin, [
    await g.getSetMarketsInstructionAsync({ admin, series: address(series), longMarket: address(L.market), shortMarket: address(S.market) }),
  ]);
  console.log(`markets ${label}: Long ${L.market}  Short ${S.market}`);
  for (const [k, v] of Object.entries(sigs)) if (k !== "list") console.log(`   ${k}: ${EX(v)}`);
  updateBook((b) => {
    const r = b as unknown as { listed?: Record<string, unknown> };
    r.listed ??= {};
    r.listed[`${gpuId}-${ym}`] = { gpu: gpuId, month, series, longMint, shortMint, longMarket: L.market, shortMarket: S.market, sigs };
  });
} else {
  console.log(`${label}: markets already set (${s.longMarket} / ${s.shortMarket})`);
}
process.exit(0);
