// Demo: one pm-AMM bet vault "Will dH100's posted price on <day> be above $X?", answered by embr.
//
//   bun run scripts/demo.ts                 # prints the plan and the SOL it would spend, sends nothing
//   bun run scripts/demo.ts --go            # runs it on devnet (needs embr-resolve deployed)
//   bun run scripts/demo.ts --resume <state file> --go
//
// Options: --creator <keypair path> (default ~/.config/embr/keys/keeper.json: it holds tUSD float)
//          --mint <SPL mint> (default tUSD; pm-AMM takes any classic SPL mint, e.g. its mUSDC)
//          --strike <micro-dollars> (default: the last posted dH100 value, so YES = "goes up")
//          --stake <micro-dollars per side> (default 10_000_000 = 10 test dollars)
//
// Steps: (1) the creator opens a bet vault whose resolver is embr-resolve's ["pm_resolver"] PDA and
// links the question in the same transaction; (2) the creator stakes YES, a fresh bettor stakes NO;
// (3) the creator launches the market (the pot becomes pm-AMM liquidity); (4) we wait for embr to
// post that day; (5) a brand-new random key, funded with 0.001 SOL and nothing else, presses resolve;
// (6) settle, the winner claims (pm-AMM pays the losing side nothing), the throwaway keys send their
// SOL back. Explorer links all along.
//
// Resumable: the state file is saved after every transaction that lands, and before sending each one
// the demo checks the chain for its effect (link exists, stake position exists, launched, resolved,
// settled, claimed), so --resume never sends a transaction twice.
//
// Devnet only, test dollars only. Never prints a secret: the throwaway keys live in the gitignored
// .state/ file so a run can be resumed.
import { address, createKeyPairSignerFromPrivateKeyBytes, type KeyPairSigner } from "@solana/kit";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isoDate, usd as fmtUsd } from "../../../packages/client/src/format";
import { balance, chainNow, getAccount, loadSigner, sendTx, sleep, TxError } from "../../keeper/src/chain";
import { keyPath } from "../../keeper/src/env";
import {
  ata,
  betCommitIx,
  betPositionPda,
  betVaultPda,
  claimBetIx,
  createAtaIx,
  dayOf,
  dayStart,
  decodeBetVault,
  decodeFix,
  decodeGpuIndex,
  decodeLink,
  EMBR,
  EMBR_RESOLVE,
  FIX_STATUS,
  initBetVaultIx,
  launchBetVaultIx,
  linkIx,
  linkPda,
  marketPda,
  outcomeYes,
  PM_AMM,
  resolveIx,
  resolverPda,
  settleBetVaultIx,
  solTransferIx,
  tokenTransferIx,
  type GpuIndexView,
} from "../src/forecast";

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const GO = process.argv.includes("--go");
const book = JSON.parse(readFileSync(new URL("../../../ops/addresses.devnet.json", import.meta.url), "utf8"));
const GPU = address(book.gpus.dH100.address as string);
const MINT = address(arg("--mint") ?? (book.tusd.mint as string));
const STAKE = BigInt(arg("--stake") ?? "10000000");
const STATE_DIR = join(import.meta.dir, "../.state");
/** pm-AMM error: the commit position was already claimed. */
const PM_ALREADY_CLAIMED = 6036;

const tx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const acct = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;

/** Dollars with only the decimals needed, at least cents: $2.05, $3.955, $3.9555. */
const usd = (micro: number | bigint) => fmtUsd(micro, { decimals: 6 }).replace(/(\.\d\d\d*?)0+$/, "$1");

interface State {
  step: "planned" | "created" | "staked" | "launched" | "resolved" | "settled" | "done";
  vaultId: string;
  marketId: string;
  betVault: string;
  market: string;
  link: string;
  day: number;
  strike: number;
  question: string;
  bettorSeed: string;
  crankerSeed: string;
  sigs: Record<string, string>;
}

async function signerFromSeed(hex: string): Promise<KeyPairSigner> {
  return createKeyPairSignerFromPrivateKeyBytes(Uint8Array.from(Buffer.from(hex, "hex")));
}
const freshSeed = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");

function save(file: string, s: State) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(s, null, 2));
  chmodSync(file, 0o600);
}

async function readGpu(): Promise<{ g: GpuIndexView; data: Uint8Array }> {
  const a = await getAccount(GPU);
  if (!a || a.owner !== EMBR) throw new Error(`dH100 index ${GPU} not found or not owned by embr`);
  return { g: decodeGpuIndex(a.data), data: a.data };
}

const exists = async (a: string) => (await getAccount(a)) !== null;

async function main() {
  const resolver = await resolverPda();
  const prog = await getAccount(EMBR_RESOLVE);
  const creator = await loadSigner(arg("--creator") ?? keyPath("keeper"));
  console.log(`embr-resolve ${EMBR_RESOLVE} ${prog?.data ? "(deployed)" : "(NOT deployed yet)"}`);
  console.log(`pm-AMM ${PM_AMM}, resolver PDA ${resolver}, creator ${creator.address}, collateral ${MINT}`);

  const resume = arg("--resume");
  let file: string;
  let s: State;
  if (resume) {
    file = resume;
    s = JSON.parse(readFileSync(file, "utf8"));
  } else {
    // Plan: the first dH100 day that leaves 90 s of commits, a 300 s+ market and slack before it ends.
    const { g, data } = await readGpu();
    if (!g.hasFirst) throw new Error("dH100 has not posted its first day yet: link would refuse (IndexNotStarted)");
    const now = await chainNow();
    let day = Math.max(g.nextDay, dayOf(g, now));
    while (dayStart(g, day + 1) - now < 90 + 420 + 60) day++;
    const last = decodeFix(data, g.nextDay - 1);
    const strike = Number(arg("--strike") ?? last?.value ?? g.lastValue);
    const vaultId = BigInt(Math.floor(Math.random() * 2 ** 52)) + 1n;
    const marketId = BigInt(Math.floor(Math.random() * 2 ** 52)) + 1n;
    const betVault = await betVaultPda(vaultId);
    s = {
      step: "planned",
      vaultId: vaultId.toString(),
      marketId: marketId.toString(),
      betVault,
      market: await marketPda(marketId),
      link: await linkPda(betVault),
      day,
      strike,
      question: `Will dH100's posted price on ${isoDate(day)} be above ${usd(strike)}?`,
      bettorSeed: freshSeed(),
      crankerSeed: freshSeed(),
      sigs: {},
    };
    file = join(STATE_DIR, `demo-${vaultId}.json`);
    console.log(`\nQuestion: ${s.question}`);
    console.log(`  dH100 runs 600-second demo days carrying real dates; day ${day} (${isoDate(day)}) ends ${new Date(dayStart(g, day + 1) * 1000).toISOString()}`);
    console.log(`  last posted: day ${g.nextDay - 1} = ${last ? usd(last.value) : "?"}; strike ${usd(strike)}; stake ${usd(STAKE)} per side`);
    console.log(`  rent + fees, estimated: ~0.04 SOL from the creator (bet vault, market, mints, metadata, link), mostly locked in pm-AMM accounts`);
    if (!GO) {
      console.log("\nDry run: nothing sent. Re-run with --go after embr-resolve is deployed.");
      return;
    }
    if (!prog) throw new Error("embr-resolve is not deployed on devnet yet");
    save(file, s);
    console.log(`state: ${file}`);
  }
  if (!GO) throw new Error("--go required to send");

  const bettor = await signerFromSeed(s.bettorSeed);
  const cranker = await signerFromSeed(s.crankerSeed);
  const vaultId = BigInt(s.vaultId);
  const marketId = BigInt(s.marketId);
  const betVault = address(s.betVault);
  const vault = async () => decodeBetVault((await getAccount(betVault))!.data);
  const readLink = async () => decodeLink((await getAccount(s.link))!.data);

  const step = async (name: State["step"], f: () => Promise<void>) => {
    const order: State["step"][] = ["planned", "created", "staked", "launched", "resolved", "settled", "done"];
    if (order.indexOf(s.step) >= order.indexOf(name)) return;
    await f();
    s.step = name;
    save(file, s);
  };
  /**
   * One transaction, at most once: skipped when its signature is saved or its effect is already on
   * chain (a crash between landing and saving), otherwise sent and saved right away. `send` returns
   * null when it finds the effect already there.
   */
  const once = async (key: string, landed: () => Promise<boolean>, send: () => Promise<string | null>) => {
    if (s.sigs[key]) return;
    if (await landed()) {
      console.log(`   ${key}: already on chain, not sent again`);
      return;
    }
    const sig = await send();
    if (sig) {
      s.sigs[key] = sig;
      save(file, s);
    }
  };

  // 1. Bet vault (resolver = our PDA) + link, atomically, so nobody can stake before the question exists.
  await step("created", async () => {
    await once("create_and_link", () => exists(s.link), async () => {
      const { g } = await readGpu();
      const now = await chainNow();
      const commitSecs = 90n;
      const marketEnd = dayStart(g, s.day + 1) - 30;
      const marketSecs = BigInt(marketEnd - (now + 20)) - commitSecs;
      if (marketSecs < 330n) throw new Error(`day ${s.day} is too close; start a new run`);
      const init = await initBetVaultIx({
        authority: creator.address,
        vaultId,
        mint: MINT,
        name: s.question,
        commitSecs,
        marketSecs,
        minTotal: 2n * STAKE,
        lpBps: 5_000,
        resolver,
        voidGraceSecs: 3_600n,
      });
      const link = await linkIx({
        creator: creator.address,
        rentPayer: creator.address,
        betVault,
        gpuIndex: GPU,
        day: s.day,
        strike: s.strike,
        yesIfAbove: true,
      });
      return sendTx("init_bet_vault+link", creator, [init, link]);
    });
    if (s.sigs.create_and_link) console.log(`1. bet vault + link: ${tx(s.sigs.create_and_link)}`);
  });

  // 2. Stakes: creator YES, a fresh bettor NO (funded with a little SOL for its position rent).
  //    Three transactions, each checked and saved on its own.
  await step("staked", async () => {
    const bettorAta = await ata(bettor.address, MINT);
    await once("fund", () => exists(bettorAta), async () =>
      sendTx("fund", creator, [
        solTransferIx(creator.address, bettor.address, 5_000_000n),
        solTransferIx(creator.address, cranker.address, 1_000_000n),
        await createAtaIx(creator.address, bettor.address, MINT),
        tokenTransferIx(await ata(creator.address, MINT), bettorAta, creator.address, STAKE),
      ]),
    );
    await once("stake_yes", async () => exists(await betPositionPda(betVault, creator.address)), async () =>
      sendTx("stake yes", creator, [await betCommitIx(creator.address, betVault, MINT, 0, STAKE)]),
    );
    await once("stake_no", async () => exists(await betPositionPda(betVault, bettor.address)), async () =>
      sendTx("stake no", bettor, [await betCommitIx(bettor.address, betVault, MINT, 1, STAKE)]),
    );
    console.log(`2. stakes: YES ${s.sigs.stake_yes ? tx(s.sigs.stake_yes) : "(on chain)"}\n           NO  ${s.sigs.stake_no ? tx(s.sigs.stake_no) : "(on chain)"}`);
  });

  // 3. Launch after the commit window (pot becomes pm-AMM liquidity at the stake-implied odds).
  await step("launched", async () => {
    await once("launch", async () => (await vault()).launched, async () => {
      const v = await vault();
      while ((await chainNow()) < v.commitEndTs + 2) await sleep(5_000);
      return sendTx("launch", creator, [await launchBetVaultIx(creator.address, betVault, MINT, marketId)], { cuLimit: 800_000 });
    });
    console.log(`3. launched market ${acct(s.market)}${s.sigs.launch ? `: ${tx(s.sigs.launch)}` : ""}`);
  });

  // 4 + 5. Wait for embr's fix of the day, then a random fresh key resolves (unless anyone already did:
  //        resolve is permissionless).
  await step("resolved", async () => {
    await once("resolve", async () => (await readLink()).resolved, async () => {
      for (;;) {
        const { g, data } = await readGpu();
        const f = g.nextDay > s.day ? decodeFix(data, s.day) : null;
        if (f) {
          const want = outcomeYes(f.value, s.strike, true) ? "YES" : "NO";
          console.log(`4. embr posted day ${s.day}: ${usd(f.value)} (${FIX_STATUS[f.status] ?? f.status}), evidence ${f.evidenceHash.slice(0, 16)}..., expected ${want}`);
          break;
        }
        process.stdout.write(`   waiting for embr to post day ${s.day} (next_day ${g.nextDay})\r`);
        await sleep(15_000);
      }
      return sendTx("resolve", cranker, [await resolveIx(cranker.address, betVault, GPU, address(s.market))]);
    });
    const l = await readLink();
    const by = l.resolvedBy === cranker.address ? `a fresh key ${cranker.address}` : l.resolvedBy;
    console.log(`5. resolved by ${by}: ${l.outcome === 1 ? "YES" : "NO"} at ${usd(l.fixValue)}${s.sigs.resolve ? `: ${tx(s.sigs.resolve)}` : ""}`);
  });

  // 6. Settle, the winner claims, sweep the throwaway keys' SOL back to the creator.
  await step("settled", async () => {
    await once("settle", async () => (await vault()).settled, async () =>
      sendTx("settle", creator, [await settleBetVaultIx(creator.address, betVault, MINT, marketId)]),
    );
    console.log(`6. settled${s.sigs.settle ? `: ${tx(s.sigs.settle)}` : ""}`);
  });
  await step("done", async () => {
    const winner = (await vault()).winningSide === 1 ? creator : bettor;
    const position = await betPositionPda(betVault, winner.address);
    // A claimed position is closed or emptied (BetPosition: 8 disc | vault | owner | 72 yes u64 | 80 no
    // u64); if pm-AMM keeps the amounts, its AlreadyClaimed refusal below catches the repeat instead.
    const claimed = async () => {
      const p = await getAccount(position);
      if (!p || p.data.length < 88) return true;
      const v = new DataView(p.data.buffer, p.data.byteOffset, p.data.byteLength);
      return v.getBigUint64(72, true) + v.getBigUint64(80, true) === 0n;
    };
    await once("claim_winner", claimed, async () => {
      try {
        return await sendTx("claim", winner, [await claimBetIx(winner.address, betVault, MINT)]);
      } catch (e) {
        if (e instanceof TxError && e.info.custom === PM_ALREADY_CLAIMED) return null;
        throw e;
      }
    });
    console.log(`   winner claimed (${winner === creator ? "creator, YES" : "bettor, NO"})${s.sigs.claim_winner ? `: ${tx(s.sigs.claim_winner)}` : ""}`);
    for (const k of [bettor, cranker]) {
      const bal = await balance(k.address);
      if (bal > 10_000n) {
        s.sigs[`sweep_${k.address.slice(0, 6)}`] = await sendTx("sweep", k, [solTransferIx(k.address, creator.address, bal - 5_000n)]);
        save(file, s);
      }
    }
  });

  console.log(`\nbet vault ${acct(s.betVault)}\nlink      ${acct(s.link)}\nindex     ${acct(GPU)}`);
}

await main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
process.exit(0);
