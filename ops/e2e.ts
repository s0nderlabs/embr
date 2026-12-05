// End-to-end devnet run of EVERY embr instruction, with a fresh test wallet, against the live
// dH100 demo series. Each step prints its explorer link; the run lands in ops/e2e/last-run.json.
//
//   bun ops/e2e.ts [--skip-trading] [--skip-admin]     phase "all": fresh wallet + agent, everything
//   bun ops/e2e.ts --resume [--skip-trading]           continue the last phase-all run (same wallet)
//   bun ops/e2e.ts --phase trading                     resume the last wallet: the 3 Phoenix CPI paths
//   bun ops/e2e.ts --phase final                       resume: settle + reclaim once the month is final
//   bun ops/e2e.ts --phase check                       read-only: verify references, simulate guards
//
// How each instruction is covered (see `coverage` in last-run.json):
//   live        a transaction sent by this run (fresh wallet, its agent, the keeper or the admin)
//   reference   the live system's own transaction (bootstrap, keeper, CRE), fetched and verified
//               on chain (succeeded, right instruction in its logs), plus a live simulation by the
//               fresh wallet that the program refuses it (the guard). Used where a real call would
//               change the live product: initialize, register_gpu, list_series, post_fix,
//               on_report, carry_fix.
//   deferred    needs the month to be final (settle, reclaim_position_rent): `--phase final`.
//
// Money: the wallet is funded by the live faucet (POST /v1/faucet, operator-signed `faucet`), plus
// a 0.03 SOL top-up from the keeper key when below 0.04 SOL. The admin key only signs idempotent
// rewrites of its own current values (set_roles, set_faucet_params, set_posters, set_markets)
// and a 0.01 tUSD mint_float: fees only (--skip-admin skips them). Keys never print; the wallet
// and agent keys are written to ~/.config/embr/keys/e2e-*.json (chmod 600).
import {
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  generateKeyPairSigner,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type TransactionSigner,
} from "./e2e/deps";
import {
  approveAgentTrade,
  ata,
  buildAndSend,
  collect,
  createAgentAllowance,
  createEmbrRpc,
  createIntent,
  decodeAgentAllowance,
  decodeConfig,
  decodeGpuIndex,
  decodeIntent,
  decodePosition,
  decodeSeries,
  EmbrTxError,
  exitPosition,
  fetchRawMany,
  generated as g,
  gpuIdBytes,
  intentPda,
  lockCost,
  mintPair,
  positionPda,
  randomNonce,
  redeemPair,
  revokeAgentAllowance,
  sellLong,
  setPayout,
  settleTokens,
  simulate,
  streamOut,
  updateAgentAllowance,
  cancelIntent,
  createAgentAllowanceInstructions,
  createAtaIdempotentIx,
  reclaimRent,
  approvalPda,
  allowancePda,
  phoenixVault,
  type EmbrRpc,
  type Series,
  decodeMarket,
} from "./e2e/deps";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { loadSigner } from "../apps/keeper/src/chain";
import { keyPath, rpcUrl, scrub } from "../apps/keeper/src/env";
import { loadBook } from "../apps/keeper/src/addresses";
import { transferSol } from "../apps/keeper/src/spl";
import { alreadyPassed, coverageOf, deadlineFor, exitCode, type Coverage, type StepRecord } from "./e2e/run-logic";

// ------------------------------------------------------------------------------------- setup

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const PHASE = (opt("--phase") ?? "all") as "all" | "trading" | "final" | "check";
const SKIP_TRADING = flag("--skip-trading");
const SKIP_ADMIN = flag("--skip-admin");
/** Phase all only: continue the last run with its wallet, skipping the steps that already passed. */
const RESUME = flag("--resume");
const API = process.env.EMBR_API_URL ?? "https://api.embr.s0nderlabs.com";
const OUT_DIR = join(import.meta.dir, "e2e");
const OUT = join(OUT_DIR, "last-run.json");
const EXPLORER = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const U = 1_000_000n;
const BPF_UPGRADEABLE = address("BPFLoaderUpgradeab1e11111111111111111111111");
const SYSVAR_IXS = address("Sysvar1nstructions1111111111111111111111111");
const usd = (x: bigint | number) => `$${(Number(x) / 1e6).toFixed(4)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const rpc: EmbrRpc = createEmbrRpc({ rpcUrl: rpcUrl() });
const book = loadBook();

interface RunFile {
  cluster: "devnet";
  program: string;
  api: string;
  wallet: string;
  walletKeyFile: string;
  agent: string;
  agentKeyFile: string;
  series: string;
  month: number;
  positions: Record<string, string>;
  tokensKept: { long: string; short: string };
  phases: Record<string, { startedAt: string; finishedAt?: string; flags: string[] }>;
  steps: StepRecord[];
  coverage: Record<string, { how: Coverage; steps: string[]; signatures: string[] }>;
}

/** Every instruction of the program (IDL order). */
const ALL_INSTRUCTIONS = [
  "initialize", "set_roles", "set_faucet_params", "register_gpu", "set_posters", "set_markets", "mint_float",
  "post_fix", "on_report", "carry_fix",
  "list_series", "mint_pair", "redeem_pair", "stream_out", "claim", "claim_many", "set_payout", "unstream", "settle", "sync", "reclaim_position_rent",
  "create_intent", "execute_intent", "cancel_intent", "expire_intent",
  "create_allowance", "update_allowance", "agent_trade", "request_approval", "approve_trade", "close_approval", "revoke_allowance",
  "faucet",
] as const;

const prev: RunFile | null = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as RunFile) : null;

function newKeyFile(prefix: string): string {
  const name = `${prefix}-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}`;
  const p = keyPath(name);
  const r = Bun.spawnSync(["solana-keygen", "new", "--no-bip39-passphrase", "--silent", "--outfile", p]);
  if (r.exitCode !== 0) throw new Error(`solana-keygen failed for ${basename(p)}`);
  chmodSync(p, 0o600);
  return basename(p);
}

let run: RunFile;
let W: KeyPairSigner;
let A: KeyPairSigner;
if (PHASE === "all" && !(RESUME && prev)) {
  const wf = newKeyFile("e2e-wallet");
  const af = newKeyFile("e2e-agent");
  W = await loadSigner(keyPath(wf.replace(/\.json$/, "")));
  A = await loadSigner(keyPath(af.replace(/\.json$/, "")));
  run = {
    cluster: "devnet",
    program: g.EMBR_PROGRAM_ADDRESS,
    api: API,
    wallet: W.address,
    walletKeyFile: wf,
    agent: A.address,
    agentKeyFile: af,
    series: "",
    month: 0,
    positions: {},
    tokensKept: { long: "0", short: "0" },
    phases: {},
    steps: [],
    coverage: {},
  };
} else if (PHASE === "check") {
  // Read-only: verify the reference transactions and simulate the guards with the existing
  // (funded) ops test wallet. Sends nothing and writes nothing.
  W = await loadSigner(keyPath("test-wallet"));
  A = await generateKeyPairSigner(); // in memory, only signs simulations
  run = { cluster: "devnet", program: g.EMBR_PROGRAM_ADDRESS, api: API, wallet: W.address, walletKeyFile: "test-wallet.json", agent: W.address, agentKeyFile: "test-wallet.json", series: "", month: 0, positions: {}, tokensKept: { long: "0", short: "0" }, phases: {}, steps: [], coverage: {} };
} else {
  if (!prev) throw new Error(`--phase ${PHASE} resumes ${OUT}, which does not exist: run the full phase first`);
  run = prev;
  W = await loadSigner(keyPath(run.walletKeyFile.replace(/\.json$/, "")));
  A = await loadSigner(keyPath(run.agentKeyFile.replace(/\.json$/, "")));
}
run.phases[PHASE] = { startedAt: new Date().toISOString(), flags: argv.filter((a) => a.startsWith("--")) };
/** Records from here on belong to this invocation (the exit code looks only at them). */
const FIRST_STEP = run.steps.length;
const ctxW = { rpc, signer: W as TransactionSigner };
const ctxA = { rpc, signer: A as TransactionSigner };

function save() {
  run.coverage = coverageOf(run.steps, ALL_INSTRUCTIONS);
  if (PHASE === "check") return;
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT, JSON.stringify(run, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
}

function errText(e: unknown): string {
  if (e instanceof EmbrTxError) return `${e.code}${e.detail ? ` (${e.detail})` : ""}: ${e.message}`;
  return scrub(e instanceof Error ? e.message : String(e));
}

/** Runs one step, prints it, records it. `fn` returns the signature (or null) and a note. */
async function step(
  name: string,
  instructions: string[],
  fn: () => Promise<{ signature?: string | null; note?: string; how?: Coverage } | void>,
): Promise<boolean> {
  if (RESUME && alreadyPassed(run.steps, PHASE, name)) {
    console.log(`[done] ${name}  (already passed in this run)`);
    return true;
  }
  const rec: StepRecord = { phase: PHASE, step: name, instructions, ok: false, how: "live", at: new Date().toISOString() };
  try {
    const r = (await fn()) ?? {};
    rec.ok = true;
    rec.how = r.how ?? "live";
    if (r.signature) {
      rec.signature = r.signature;
      rec.explorer = EXPLORER(r.signature);
    }
    if (r.note) rec.note = r.note;
    console.log(`[ok]   ${name}  (${instructions.join(", ")})${r.note ? `  ${r.note}` : ""}${rec.explorer ? `\n       ${rec.explorer}` : ""}`);
  } catch (e) {
    rec.error = errText(e);
    if (e instanceof EmbrTxError && e.signature) {
      rec.signature = e.signature;
      rec.explorer = EXPLORER(e.signature);
    }
    console.log(`[FAIL] ${name}  (${instructions.join(", ")})  ${rec.error}${rec.explorer ? `\n       ${rec.explorer}` : ""}`);
  }
  run.steps.push(rec);
  save();
  return rec.ok;
}

function noteStep(name: string, instructions: string[], how: Coverage, note: string) {
  run.steps.push({ phase: PHASE, step: name, instructions, ok: false, how, note, at: new Date().toISOString() });
  console.log(`[${how}] ${name}  (${instructions.join(", ")})  ${note}`);
  save();
}

async function send(ctx: { rpc: EmbrRpc; signer: TransactionSigner }, ixs: Instruction[]): Promise<string> {
  return (await buildAndSend(ctx, ixs)).signature;
}

/** Simulates `ixs` paid by the fresh wallet and requires the program to refuse with `code`. */
async function expectRefusal(ixs: Instruction[], code: string): Promise<string> {
  const sim = await simulate(ctxW, ixs);
  if (sim.ok) throw new Error(`simulation unexpectedly succeeded (expected ${code})`);
  if (sim.error?.code !== code) throw new Error(`expected ${code}, simulation refused with ${sim.error?.code}: ${sim.error?.message}`);
  return `live guard: the fresh wallet is refused with ${code} (simulated, nothing sent)`;
}

/** Fetches `sig` and requires success and `Instruction: <Name>` in its logs. */
async function verifyTx(sig: string, anchorName: string): Promise<string> {
  const tx = await rpc.getTransaction(sig as never, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }).send();
  if (!tx) throw new Error(`transaction ${sig} not found`);
  if (tx.meta?.err) throw new Error(`transaction ${sig} failed on chain: ${JSON.stringify(tx.meta.err)}`);
  const logs = (tx.meta?.logMessages ?? []).map(String);
  if (!logs.some((l) => l.includes(`Instruction: ${anchorName}`))) throw new Error(`transaction ${sig} has no ${anchorName} instruction`);
  return `slot ${tx.slot}, ${new Date(Number(tx.blockTime ?? 0) * 1000).toISOString()}`;
}

async function chainNow(): Promise<number> {
  const slot = await rpc.getSlot({ commitment: "confirmed" }).send();
  const t = await rpc.getBlockTime(slot).send();
  return Number(t);
}

async function raw(addr: string): Promise<Uint8Array | null> {
  const [r] = await fetchRawMany(rpc, [addr]);
  return r ? r.data : null;
}

async function tokenBalance(addr: string): Promise<bigint> {
  try {
    const r = await rpc.getTokenAccountBalance(addr as never, { commitment: "confirmed" }).send();
    return BigInt(r.value.amount);
  } catch {
    return 0n;
  }
}

async function solBalance(addr: string): Promise<bigint> {
  return BigInt((await rpc.getBalance(addr as never, { commitment: "confirmed" }).send()).value);
}

// ------------------------------------------------------------------------------ chain context

const cfg = decodeConfig((await raw(book.config!))!);
const dGpuAddr = address(book.gpus.dH100!.address);
const gpuNow = async () => decodeGpuIndex((await raw(dGpuAddr))!);

const isLive = (s: Series) => s.k < s.n && s.longMarket !== "11111111111111111111111111111111";

/** The live demo series: unfinished, markets set, lowest month; or the recorded one when resuming.
 *  The trading phase needs open Phoenix books, so it moves on to the live month when the recorded
 *  one has finished (the keeper closes a finished month's markets when it rolls). Candidates come
 *  from the address book plus the live API, since the keeper lists later demo months itself. */
async function pickSeries(): Promise<{ address: Address; data: Series }> {
  if (run.series) {
    const data = decodeSeries((await raw(run.series))!);
    if (PHASE !== "trading" || isLive(data)) return { address: address(run.series), data };
    console.log(`  recorded series ${run.series} is no longer live (k ${data.k}/${data.n}); picking the live demo month`);
  }
  const cands = new Map<string, number>();
  for (const m of Object.values(book.demo.months)) cands.set(m.series, m.month);
  try {
    const list = (await (await fetch(`${API}/v1/series`)).json()) as { gpu: string; month: number; address: string }[];
    for (const x of list) if (x.gpu === "dH100") cands.set(x.address, x.month);
  } catch {
    /* API down: the address book alone */
  }
  for (const [addr] of [...cands].sort((a, b) => a[1] - b[1])) {
    const d = await raw(addr);
    if (!d) continue;
    const s = decodeSeries(d);
    if (isLive(s)) return { address: address(addr), data: s };
  }
  throw new Error("no live demo series with markets");
}
const S = await pickSeries();
run.series = S.address;
run.month = S.data.month;
const seriesNow = async () => decodeSeries((await raw(S.address))!);
const usdW = ata(W.address, cfg.usdMint);
console.log(`embr e2e  phase ${PHASE}${SKIP_TRADING ? " --skip-trading" : ""}${SKIP_ADMIN ? " --skip-admin" : ""}`);
console.log(`  wallet ${W.address}  agent ${A.address}`);
console.log(`  series ${S.address} (dH100 month ${S.data.month}, k ${S.data.k}/${S.data.n}, floor ${usd(S.data.floor)}, cap ${usd(S.data.cap)})`);
console.log(`  month final after ${new Date((Number(S.data.startTs) + S.data.n * Number(S.data.daySecs)) * 1000).toISOString()} (+ the last fix)`);

/** Best ask of a side's book, micro-dollars. */
async function bestAsk(side: "long" | "short"): Promise<bigint> {
  const s = await seriesNow();
  const m = side === "long" ? s.longMarket : s.shortMarket;
  const dec = decodeMarket((await raw(m))!, { depth: 5, unixTimestamp: BigInt(await chainNow()) });
  if (!dec.book.bestAsk) throw new Error(`no ask on the ${side} book`);
  return dec.book.bestAsk;
}

/** Waits until the demo index has posted a day after `afterNextDay - 1` (one more fix). */
async function waitForFix(afterNextDay: number, label: string): Promise<number> {
  const t0 = Date.now();
  for (;;) {
    const gi = await gpuNow();
    if (gi.nextDay > afterNextDay) return gi.nextDay;
    if (Date.now() - t0 > 900_000) throw new Error(`no new dH100 fix within 15 minutes (${label})`);
    await sleep(10_000);
  }
}

async function waitUntilChain(ts: number) {
  while ((await chainNow()) < ts) await sleep(5_000);
}

// Trading helpers (execute_intent / agent_trade / approve_trade): built from the generated
// builders with the series' own market and vaults (the client action covers approve_trade).
async function marketAccounts(side: 0 | 1) {
  const s = await seriesNow();
  const market = side === 0 ? s.longMarket : s.shortMarket;
  const sideMint = side === 0 ? s.longMint : s.shortMint;
  return { market, sideMint, baseVault: phoenixVault(market, sideMint), quoteVault: phoenixVault(market, cfg.usdMint) };
}

async function executeIntentIx(intent: Address): Promise<Instruction> {
  const it = decodeIntent((await raw(intent))!);
  const side = it.side as 0 | 1;
  const m = await marketAccounts(side);
  return g.getExecuteIntentInstructionAsync({
    executor: W,
    gpuIndex: dGpuAddr,
    series: S.address,
    intent,
    intentRentPayer: it.rentPayer,
    owner: it.owner,
    sideMint: m.sideMint,
    ownerTok: ata(it.owner, m.sideMint),
    ownerUsd: ata(it.owner, cfg.usdMint),
    position: positionPda(S.address, it.owner, it.positionNonce).address,
    phoenixProgram: cfg.phoenixProgram,
    market: m.market,
    baseVault: m.baseVault,
    quoteVault: m.quoteVault,
  });
}

async function agentTradeIx(q: bigint, maxPrice: number, nonce: bigint): Promise<Instruction> {
  const m = await marketAccounts(0);
  return g.getAgentTradeInstructionAsync({
    agent: A,
    rentPayer: A,
    allowance: allowancePda(W.address, A.address).address,
    owner: W.address,
    gpuIndex: dGpuAddr,
    series: S.address,
    sideMint: m.sideMint,
    ownerTok: ata(W.address, m.sideMint),
    ownerUsd: usdW,
    position: positionPda(S.address, W.address, nonce).address,
    phoenixProgram: cfg.phoenixProgram,
    market: m.market,
    baseVault: m.baseVault,
    quoteVault: m.quoteVault,
    side: 0,
    q,
    maxPrice,
    daily: false,
    nonce,
  });
}

async function requestApproval(nonce: bigint, q: bigint, maxPrice: number, expiresTs: number): Promise<{ sig: string; approval: Address }> {
  const allowance = allowancePda(W.address, A.address).address;
  const approval = approvalPda(allowance, nonce).address;
  const sig = await send(ctxA, [
    await g.getRequestApprovalInstructionAsync({ agent: A, rentPayer: A, allowance, series: S.address, approval, nonce, side: 0, q, maxPrice, daily: false, expiresTs: BigInt(expiresTs) }),
  ]);
  return { sig, approval };
}

const roundTick = (p: bigint) => Number(((p + 9_999n) / 10_000n) * 10_000n);

// =============================================================================================
// Phase: all
// =============================================================================================

async function phaseAll() {
  // ---- funding ------------------------------------------------------------------------------
  await step("faucet drip through the live API", ["faucet"], async () => {
    const res = await fetch(`${API}/v1/faucet`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: W.address }) });
    const body = (await res.json()) as { signature?: string; tusd?: string; sol?: string; error?: string };
    if (!res.ok || !body.signature) throw new Error(`POST /v1/faucet -> HTTP ${res.status} ${JSON.stringify(body)}`);
    await verifyTx(body.signature, "Faucet");
    return { signature: body.signature, note: `${usd(BigInt(body.tusd ?? 0))} tUSD + ${Number(body.sol ?? 0) / 1e9} SOL` };
  });
  // The API confirms before answering; wait until our RPC sees the funds too.
  for (let i = 0; i < 20 && (await tokenBalance(usdW)) === 0n; i++) await sleep(3_000);
  const sol = await solBalance(W.address);
  if (sol < 40_000_000n) {
    await step("SOL top-up from the keeper key (rent for positions, intents, approvals)", [], async () => {
      const keeper = await loadSigner(keyPath("keeper"));
      const sig = await send({ rpc, signer: keeper }, [withSigner(transferSol({ from: keeper.address, to: W.address, lamports: 30_000_000n }), keeper)]);
      return { signature: sig, note: `0.03 SOL (wallet had ${Number(sol) / 1e9})` };
    });
  }
  await step("fund the agent with SOL for its own fees and approval rent", [], async () => {
    const sig = await send(ctxW, [withSigner(transferSol({ from: W.address, to: A.address, lamports: 8_000_000n }), W)]);
    return { signature: sig, note: "0.008 SOL" };
  });

  // ---- series: pair, stream, trade ------------------------------------------------------------
  await step("lockCost: Phoenix buy 0.1 Long from the keeper's asks + stream_out (daily) in one tx", ["stream_out"], async () => {
    const r = await lockCost(ctxW, { series: S.address, q: 100_000n });
    run.positions.lockCostLong = r.created!;
    return { signature: r.signature, note: `position ${r.created}` };
  });
  await step("mintPair 2 (2 Long + 2 Short for 2 x cap)", ["mint_pair"], async () => {
    const r = await mintPair(ctxW, { series: S.address, q: 2n * U });
    return { signature: r.signature };
  });
  await step("redeemPair 0.5", ["redeem_pair"], async () => {
    const r = await redeemPair(ctxW, { series: S.address, q: 500_000n });
    return { signature: r.signature };
  });
  await step("streamOut 1 Short (daily position from held tokens)", ["stream_out"], async () => {
    const r = await streamOut(ctxW, { series: S.address, side: "short", q: U });
    run.positions.streamShort = r.created!;
    return { signature: r.signature, note: `position ${r.created}` };
  });
  await step("setPayout: the Short position pays the agent's wallet", ["set_payout"], async () => {
    const r = await setPayout(ctxW, { position: run.positions.streamShort!, payee: A.address });
    return { signature: r.signature };
  });
  await step("sync the series (anyone)", ["sync"], async () => {
    const sig = await send(ctxW, [g.getSyncInstruction({ gpuIndex: dGpuAddr, series: S.address, maxDays: 31 })]);
    const s = await seriesNow();
    return { signature: sig, note: `k ${s.k}/${s.n}` };
  });

  // ---- intents (never-firing triggers so the keeper's executor leaves them alone) -------------
  const now0 = await chainNow();
  const P = run.positions;
  await step("createIntent (ABOVE $990, buy 0.1 Long <= $5.00)", ["create_intent"], async () => {
    const r = await createIntent(ctxW, { series: S.address, side: "long", q: 100_000n, triggerKind: "above", triggerValue: 990_000_000n, maxPrice: 5_000_000n, expiry: now0 + 86_400 });
    P.cancelIntent = r.created!;
    return { signature: r.signature, note: `intent ${r.created}, escrow $0.50` };
  });
  await step("cancelIntent (escrow back)", ["cancel_intent"], async () => {
    const r = await cancelIntent(ctxW, { intent: P.cancelIntent! });
    return { signature: r.signature };
  });
  const EXPIRING_INTENT = "createIntent with a 45 s expiry";
  P.expireAt = deadlineFor(P.expireAt, RESUME && alreadyPassed(run.steps, PHASE, EXPIRING_INTENT), now0, 45);
  const expireAt = Number(P.expireAt);
  await step(EXPIRING_INTENT, ["create_intent"], async () => {
    const r = await createIntent(ctxW, { series: S.address, side: "long", q: 100_000n, triggerKind: "above", triggerValue: 990_000_000n, maxPrice: 5_000_000n, expiry: expireAt });
    P.expireIntent = r.created!;
    return { signature: r.signature, note: `intent ${r.created}` };
  });

  // ---- agent allowance --------------------------------------------------------------------------
  const allowance = allowancePda(W.address, A.address).address;
  await step("createAgentAllowance: $5 pocket, $0.50 a trade, 3 a day, 1 day", ["create_allowance"], async () => {
    const r = await createAgentAllowance(ctxW, { agent: A.address, budget: 5n * U, capPerTrade: 500_000n, tradesPerDay: 3, endTs: now0 + 86_400 });
    return { signature: r.signature, note: `allowance ${r.created}` };
  });
  await step("updateAgentAllowance: +$1 budget, $0.60 a trade", ["update_allowance"], async () => {
    const r = await updateAgentAllowance(ctxW, { agent: A.address, addBudget: U, capPerTrade: 600_000n });
    const al = decodeAgentAllowance((await raw(allowance))!);
    return { signature: r.signature, note: `budget ${usd(al.budget)}, escrow ${usd(al.escrow)}, cap ${usd(al.capPerTrade)}` };
  });
  const EXPIRING_APPROVAL = "request_approval by the agent (0.2 Long, above its cap), expires in 45 s";
  P.approvalExpiry = deadlineFor(P.approvalExpiry, RESUME && alreadyPassed(run.steps, PHASE, EXPIRING_APPROVAL), await chainNow(), 45);
  const approvalExpiry = Number(P.approvalExpiry);
  await step(EXPIRING_APPROVAL, ["request_approval"], async () => {
    const r = await requestApproval(randomNonce(), 200_000n, 4_500_000, approvalExpiry);
    P.expiringApproval = r.approval;
    return { signature: r.sig, note: `approval ${r.approval}` };
  });

  // ---- trading intent: must exist before the next fix ---------------------------------------
  let tradeIntent: Address | undefined;
  if (!SKIP_TRADING) tradeIntent = await createTradeIntent();

  // ---- admin: idempotent rewrites of the live values -------------------------------------------
  if (SKIP_ADMIN) noteStep("admin instructions", ["set_roles", "set_faucet_params", "set_posters", "set_markets", "mint_float"], "skipped", "--skip-admin");
  else await adminSteps();

  // ---- the live system's own transactions + live guards ---------------------------------------
  await referenceSteps();

  // ---- after the next fix ----------------------------------------------------------------------
  const nd = (await gpuNow()).nextDay;
  console.log(`  waiting for the next dH100 fix (next day ${nd}) ...`);
  await step("wait for the next demo fix", [], async () => {
    const after = await waitForFix(nd, "claim");
    return { note: `index next_day ${nd} -> ${after}` };
  });
  await step("expire_intent by anyone after its expiry (full refund)", ["expire_intent"], async () => {
    await waitUntilChain(expireAt);
    const it = decodeIntent((await raw(P.expireIntent!))!);
    const sig = await send(ctxW, [await g.getExpireIntentInstructionAsync({ intent: address(P.expireIntent!), rentPayer: it.rentPayer, ownerUsd: usdW })]);
    return { signature: sig, note: `refunded ${usd(it.escrow)}` };
  });
  await step("close_approval by anyone after its expiry (rent back to the agent)", ["close_approval"], async () => {
    await waitUntilChain(approvalExpiry);
    const sig = await send(ctxW, [g.getCloseApprovalInstruction({ approval: address(P.expiringApproval!), rentPayer: A.address })]);
    return { signature: sig };
  });
  await step("collect one position (claim)", ["claim"], async () => {
    const before = await tokenBalance(usdW);
    const r = await collect(ctxW, { position: run.positions.lockCostLong! });
    const p = decodePosition((await raw(run.positions.lockCostLong!))!);
    return { signature: r.signature, note: `paid ${usd((await tokenBalance(usdW)) - before)} now, position paid ${usd(p.paid)} total (the keeper's crank may have paid first)` };
  });
  await step("collect both positions (claim_many)", ["claim_many"], async () => {
    const r = await collect(ctxW, { positions: [run.positions.lockCostLong!, run.positions.streamShort!] });
    const ps = await Promise.all([run.positions.lockCostLong!, run.positions.streamShort!].map(async (a) => decodePosition((await raw(a))!)));
    return { signature: r.signature, note: `paid so far: Long ${usd(ps[0]!.paid)}, Short ${usd(ps[1]!.paid)} (Short to the agent's wallet)` };
  });
  await step("setPayout back to the wallet", ["set_payout"], async () => {
    const r = await setPayout(ctxW, { position: run.positions.streamShort!, payee: W.address });
    return { signature: r.signature };
  });
  await step("exitPosition: unstream the Long position + Phoenix sell in one tx", ["unstream"], async () => {
    const p = decodePosition((await raw(run.positions.lockCostLong!))!);
    const r = await exitPosition(ctxW, { position: run.positions.lockCostLong! });
    return { signature: r.signature, note: `repaid ${usd(p.paid)}, sold ${Number(p.q) / 1e6} Long` };
  });
  await step("sellLong 0.5 on Phoenix", [], async () => {
    const r = await sellLong(ctxW, { series: S.address, q: 500_000n });
    return { signature: r.signature };
  });

  if (SKIP_TRADING) {
    noteStep("Phoenix CPI paths", ["execute_intent", "agent_trade", "approve_trade"], "skipped", "--skip-trading (deployed binary predates the trading CPI); run `bun ops/e2e.ts --phase trading` after the upgrade");
  } else {
    await tradingSteps(tradeIntent);
  }

  await step("revokeAgentAllowance (escrow refunded, allowance closed)", ["revoke_allowance"], async () => {
    const al = decodeAgentAllowance((await raw(allowance))!);
    const r = await revokeAgentAllowance(ctxW, { agent: A.address });
    return { signature: r.signature, note: `refunded ${usd(al.escrow)}` };
  });

  const longLeft = await tokenBalance(ata(W.address, S.data.longMint));
  const shortLeft = await tokenBalance(ata(W.address, S.data.shortMint));
  run.tokensKept = { long: longLeft.toString(), short: shortLeft.toString() };
  noteStep("settle + reclaim_position_rent", ["settle", "reclaim_position_rent"], "deferred",
    `month ${S.data.month} is not final yet; kept ${Number(longLeft) / 1e6} Long + ${Number(shortLeft) / 1e6} Short and the open Short position ${run.positions.streamShort}: run \`bun ops/e2e.ts --phase final\` after the month ends`);
}

// ---------------------------------------------------------------------------------- admin

async function adminSteps() {
  const admin = await loadSigner(keyPath("embr-admin-devnet"));
  const ctx = { rpc, signer: admin as TransactionSigner };
  const c = decodeConfig((await raw(book.config!))!);
  await step("set_roles with the live values (idempotent)", ["set_roles"], async () => {
    const sig = await send(ctx, [
      await g.getSetRolesInstructionAsync({
        admin,
        faucetOperators: c.faucetOperators as [Address, Address],
        creForwarder: c.creForwarder,
        creTransmitter: c.creTransmitter,
        creWorkflowOwner: c.creWorkflowOwner,
        creWorkflowName: c.creWorkflowName,
      }),
    ]);
    const after = decodeConfig((await raw(book.config!))!);
    if (after.creForwarder !== c.creForwarder || after.creTransmitter !== c.creTransmitter) throw new Error("roles changed");
    return { signature: sig };
  });
  await step("set_faucet_params with the live values (idempotent)", ["set_faucet_params"], async () => {
    const sig = await send(ctx, [
      await g.getSetFaucetParamsInstructionAsync({ admin, dripAmount: c.dripAmount, dripLamports: c.dripLamports, dripPeriodSecs: c.dripPeriodSecs, faucetCapTotal: c.faucetCapTotal }),
    ]);
    return { signature: sig, note: `drip ${usd(c.dripAmount)} + ${Number(c.dripLamports) / 1e9} SOL every ${c.dripPeriodSecs} s, cap ${usd(c.faucetCapTotal)}` };
  });
  await step("set_posters on dH100 with the live posters (idempotent)", ["set_posters"], async () => {
    const gi = await gpuNow();
    const sig = await send(ctx, [await g.getSetPostersInstructionAsync({ admin, gpuIndex: dGpuAddr, posters: gi.posters as [Address, Address] })]);
    return { signature: sig };
  });
  await step("set_markets on the demo series with its own markets (idempotent)", ["set_markets"], async () => {
    const s = await seriesNow();
    const sig = await send(ctx, [await g.getSetMarketsInstructionAsync({ admin, series: S.address, longMarket: s.longMarket, shortMarket: s.shortMarket })]);
    return { signature: sig };
  });
  await step("mint_float 0.01 tUSD to the test wallet", ["mint_float"], async () => {
    const sig = await send(ctx, [
      createAtaIdempotentIx({ payer: admin, owner: W.address, mint: cfg.usdMint }),
      await g.getMintFloatInstructionAsync({ admin, usdMint: cfg.usdMint, to: usdW, amount: 10_000n }),
    ]);
    return { signature: sig };
  });
}

/** Attach `s` to any account of `ix` that needs its signature (instructions built from plain addresses). */
function withSigner(ix: Instruction, s: TransactionSigner): Instruction {
  return { ...ix, accounts: ix.accounts?.map((m) => (m.address === s.address && (m.role === 2 || m.role === 3) ? { ...m, signer: s } : m)) } as Instruction;
}

// ------------------------------------------------------------------------------ references

async function findGpuTx(anchorName: string, limit = 1000): Promise<string | null> {
  const sigs = await rpc.getSignaturesForAddress(dGpuAddr, { limit }).send();
  // oldest first: on_report posted the first demo day
  for (const s of [...sigs].reverse()) {
    if (s.err) continue;
    const tx = await rpc.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }).send();
    if ((tx?.meta?.logMessages ?? []).some((l) => String(l).includes(`Instruction: ${anchorName}`))) return s.signature;
  }
  return null;
}

async function referenceSteps() {
  const programData = (await getProgramDerivedAddress({ programAddress: BPF_UPGRADEABLE, seeds: [getAddressEncoder().encode(address(g.EMBR_PROGRAM_ADDRESS))] }))[0];
  await step("initialize (bootstrap tx) + guard: only the upgrade authority", ["initialize"], async () => {
    const sig = book.sigs.initialize!;
    const when = await verifyTx(sig, "Initialize");
    // Anchor creates `config` before it checks program_data, so on the live (initialized) program
    // a second initialize dies on "account already in use" (System error 0) first; the
    // NotUpgradeAuthority guard itself is proven in LiteSVM (test_failures).
    const sim = await simulate(ctxW, [
      await g.getInitializeInstructionAsync({ admin: W, programData, rentPayer: W, usdMint: cfg.usdMint, dripAmount: 1n, dripLamports: 0n, dripPeriodSecs: 1, faucetCapTotal: 1n, phoenixProgram: cfg.phoenixProgram }),
    ]);
    if (sim.ok) throw new Error("a second initialize simulated successfully");
    const inUse = sim.logs.some((l) => /already in use/.test(l));
    if (sim.error?.code !== "NotUpgradeAuthority" && !inUse) throw new Error(`unexpected refusal ${sim.error?.code}: ${sim.error?.message}`);
    const guard = inUse ? "live guard: a stranger's initialize is refused (Config already exists)" : "live guard: a stranger's initialize is refused with NotUpgradeAuthority";
    return { signature: sig, how: "reference", note: `${when}; ${guard} (simulated, nothing sent)` };
  });
  await step("register_gpu (bootstrap tx for dH100) + guard: admin only", ["register_gpu"], async () => {
    const sig = book.sigs.register_dH100!;
    const when = await verifyTx(sig, "RegisterGpu");
    const guard = await expectRefusal(
      [
        await g.getRegisterGpuInstructionAsync({
          admin: W, rentPayer: W, gpuId: gpuIdBytes("e2eX"), label: new Uint8Array(16), demo: true, daySecs: 60, epochTs: 0n, epochDay: 0,
          graceSecs: 60, methodHash: new Uint8Array(32), firstDay: 0, posters: [W.address, W.address],
        }),
      ],
      "NotAdmin",
    );
    return { signature: sig, how: "reference", note: `${when}; ${guard}` };
  });
  await step("list_series (the keeper listed this demo month)", ["list_series"], async () => {
    const m = book.demo.months[String(S.data.month)];
    const sig = m?.sigs?.list;
    if (!sig) throw new Error(`no list signature recorded for month ${S.data.month}`);
    return { signature: sig, how: "reference", note: await verifyTx(sig, "ListSeries") };
  });
  await step("post_fix (the keeper's latest demo fix) + guard: posters only", ["post_fix"], async () => {
    const fixes = ((book.demo as { fixes?: Record<string, string> }).fixes ?? {});
    const days = Object.keys(fixes).map(Number).sort((a, b) => b - a);
    let sig: string | undefined;
    for (const d of days) {
      const s = fixes[String(d)];
      try {
        await verifyTx(s!, "PostFix");
        sig = s;
        break;
      } catch {
        /* older entry may be an on_report; keep looking */
      }
    }
    sig ??= (await findGpuTx("PostFix", 200)) ?? undefined;
    if (!sig) throw new Error("no post_fix transaction found");
    const when = await verifyTx(sig, "PostFix");
    const gi = await gpuNow();
    const guard = await expectRefusal(
      [g.getPostFixInstruction({ poster: W, gpuIndex: dGpuAddr, day: gi.nextDay, values: [4_000_000], heldMask: 0, evidenceHash: new Uint8Array(32) })],
      "NotPoster",
    );
    return { signature: sig, how: "reference", note: `${when}; ${guard}` };
  });
  await step("on_report (CRE mock forwarder delivered a demo fix) + guard: forwarder only", ["on_report"], async () => {
    const sig = await findGpuTx("OnReport");
    if (!sig) throw new Error("no on_report transaction on dH100");
    const when = await verifyTx(sig, "OnReport");
    const guard = await expectRefusal(
      [
        await g.getOnReportInstructionAsync({
          forwarderState: address("5Tipz3yhTBdVsDbaBxZkrp7Gjf3brGq5SKkxReefPMP7"),
          forwarderAuthority: W,
          gpuIndex: dGpuAddr,
          instructions: SYSVAR_IXS,
          metadata: new Uint8Array(64),
          report: new Uint8Array(0),
        }),
      ],
      "NotForwarder",
    );
    return { signature: sig, how: "reference", note: `${when}; ${guard}` };
  });
  await step("carry_fix (guard live; the demo keeper has never missed a day)", ["carry_fix"], async () => {
    const gi = await gpuNow();
    const sim = await simulate(ctxW, [g.getCarryFixInstruction({ caller: W, gpuIndex: dGpuAddr, day: gi.nextDay })]);
    if (sim.ok) throw new Error("carry_fix simulation unexpectedly succeeded");
    const code = sim.error?.code;
    if (code !== "DayNotEnded" && code !== "GraceNotOver") throw new Error(`unexpected refusal ${code}`);
    const sig = await findGpuTx("CarryFix", 200);
    if (sig) return { signature: sig, how: "reference", note: `${await verifyTx(sig, "CarryFix")}; live guard ${code}` };
    return { how: "reference", note: `no carried day on dH100 yet; a stranger carrying day ${gi.nextDay} now is refused with ${code} (simulated). The success path (stranger after grace) runs in LiteSVM test_failures` };
  });
}

// --------------------------------------------------------------------------------- trading

/**
 * Addresses a step creates for later steps live in run.positions, not in a local: a `--resume`
 * skips a step that already passed without running its body, and still needs what it created.
 */
async function createTradeIntent(): Promise<Address | undefined> {
  const ok = await step("createIntent that fires on the next fix (ABOVE $0.10, buy 0.1 Long <= ask + 5%)", ["create_intent"], async () => {
    const ask = await bestAsk("long");
    const maxPrice = roundTick((ask * 105n) / 100n);
    const r = await createIntent(ctxW, { series: S.address, side: "long", q: 100_000n, triggerKind: "above", triggerValue: 100_000n, maxPrice: BigInt(maxPrice), expiry: (await chainNow()) + 7_200 });
    run.positions.tradeIntent = r.created!;
    return { signature: r.signature, note: `intent ${r.created}, max ${usd(maxPrice)}` };
  });
  return ok && run.positions.tradeIntent ? address(run.positions.tradeIntent) : undefined;
}

async function tradingSteps(intent?: Address) {
  if (intent) {
    await step("execute_intent (anyone; Phoenix CPI, tokens to the owner)", ["execute_intent"], async () => {
      const it = decodeIntent((await raw(intent))!);
      const created = it.createdDay;
      const gi = await gpuNow();
      if (gi.nextDay <= created) await waitForFix(created, "execute_intent");
      if (!(await raw(intent))) {
        // The keeper's executor fired it first: report its transaction.
        const sigs = await rpc.getSignaturesForAddress(intent, { limit: 5 }).send();
        const exec = sigs.find((s) => !s.err && s.signature !== undefined);
        return { signature: exec?.signature, note: "executed by the keeper's intent executor before this run got to it" };
      }
      const before = await tokenBalance(ata(W.address, S.data.longMint));
      const sig = await send(ctxW, [await executeIntentIx(intent)]);
      const after = await tokenBalance(ata(W.address, S.data.longMint));
      return { signature: sig, note: `+${Number(after - before) / 1e6} Long to the owner` };
    });
  }
  await step("agent_trade (agent signs; 0.1 Long within its cap, tokens to the owner)", ["agent_trade"], async () => {
    const ask = await bestAsk("long");
    const before = await tokenBalance(ata(W.address, S.data.longMint));
    const sig = await send(ctxA, [await agentTradeIx(100_000n, roundTick((ask * 103n) / 100n), randomNonce())]);
    const after = await tokenBalance(ata(W.address, S.data.longMint));
    return { signature: sig, note: `+${Number(after - before) / 1e6} Long to the owner` };
  });
  const requested = await step("request_approval above the cap (0.2 Long), for the owner to approve", ["request_approval"], async () => {
    const ask = await bestAsk("long");
    const r = await requestApproval(randomNonce(), 200_000n, roundTick((ask * 103n) / 100n), (await chainNow()) + 900);
    run.positions.tradeApproval = r.approval;
    return { signature: r.sig, note: `approval ${r.approval}` };
  });
  const approval = requested && run.positions.tradeApproval ? address(run.positions.tradeApproval) : undefined;
  if (approval) {
    await step("approveAgentTrade (owner signs; Phoenix CPI)", ["approve_trade"], async () => {
      const before = await tokenBalance(ata(W.address, S.data.longMint));
      const r = await approveAgentTrade(ctxW, { approval });
      const after = await tokenBalance(ata(W.address, S.data.longMint));
      return { signature: r.signature, note: `+${Number(after - before) / 1e6} Long to the owner` };
    });
  }
}

async function phaseTrading() {
  const now = await chainNow();
  const allowance = allowancePda(W.address, A.address).address;
  if ((await solBalance(A.address)) < 4_000_000n) {
    await step("fund the agent with SOL", [], async () => ({ signature: await send(ctxW, [withSigner(transferSol({ from: W.address, to: A.address, lamports: 6_000_000n }), W)]) }));
  }
  if (!(await raw(allowance))) {
    await step("createAgentAllowance for the trading phase", ["create_allowance"], async () => {
      const r = await createAgentAllowance(ctxW, { agent: A.address, budget: 5n * U, capPerTrade: 600_000n, tradesPerDay: 3, endTs: now + 86_400 });
      return { signature: r.signature };
    });
  }
  const intent = await createTradeIntent();
  await tradingSteps(intent);
  await step("revokeAgentAllowance", ["revoke_allowance"], async () => {
    const r = await revokeAgentAllowance(ctxW, { agent: A.address });
    return { signature: r.signature };
  });
}

/**
 * Check mode: simulate the three CPI builders against the deployed program with the accounts they
 * need created in the same transaction (nothing is sent). Before the upgrade the deployed
 * binary answers NotImplemented (or an earlier check such as FixTooOld); either proves the
 * account lists pass Anchor's validation.
 */
async function cpiShapeCheck() {
  const ok = ["NotImplemented", "FixTooOld", "IntentNotTriggered"];
  await step("simulate create_allowance + agent_trade (shape check)", [], async () => {
    const created = await createAgentAllowanceInstructionsFor();
    const sim = await simulate(ctxW, [...created, await agentTradeIx(100_000n, 5_000_000, randomNonce())]);
    if (sim.ok) return { how: "skipped", note: "simulation succeeded: the deployed binary already has the trading CPI" };
    if (!ok.includes(String(sim.error?.code))) throw new Error(`${sim.error?.code}: ${sim.error?.message}`);
    return { how: "skipped", note: `deployed program answered ${sim.error?.code}` };
  });
}

async function createAgentAllowanceInstructionsFor(): Promise<Instruction[]> {
  return (await createAgentAllowanceInstructions(ctxW, { agent: A.address, budget: U, capPerTrade: U, tradesPerDay: 3, endTs: (await chainNow()) + 3_600 })).instructions;
}

// ----------------------------------------------------------------------------------- final

async function phaseFinal() {
  let s = await seriesNow();
  if (s.k < s.n) {
    await step("sync the series", ["sync"], async () => ({ signature: await send(ctxW, [g.getSyncInstruction({ gpuIndex: dGpuAddr, series: S.address, maxDays: 31 })]) }));
    s = await seriesNow();
  }
  if (s.k < s.n) {
    noteStep("settle + reclaim_position_rent", ["settle", "reclaim_position_rent"], "deferred", `month not final yet (k ${s.k}/${s.n}); run again after ${new Date((Number(s.startTs) + s.n * Number(s.daySecs)) * 1000).toISOString()}`);
    return;
  }
  const longQ = (await tokenBalance(ata(W.address, s.longMint))) / 100n * 100n;
  const shortQ = (await tokenBalance(ata(W.address, s.shortMint))) / 100n * 100n;
  if (longQ > 0n) await step(`settleTokens ${Number(longQ) / 1e6} Long`, ["settle"], async () => ({ signature: (await settleTokens(ctxW, { series: S.address, side: "long", q: longQ })).signature }));
  if (shortQ > 0n) await step(`settleTokens ${Number(shortQ) / 1e6} Short`, ["settle"], async () => ({ signature: (await settleTokens(ctxW, { series: S.address, side: "short", q: shortQ })).signature }));
  const pos = run.positions.streamShort!;
  const p = decodePosition((await raw(pos))!);
  if (!p.closed) await step("final claim closes the Short position", ["claim"], async () => ({ signature: (await collect(ctxW, { position: pos })).signature }));
  await step("reclaim_position_rent of the closed Short position", ["reclaim_position_rent"], async () => ({ signature: (await reclaimRent(ctxW, { position: pos })).signature }));
}

// ------------------------------------------------------------------------------------- main

let aborted = false;
try {
  if (PHASE === "all") await phaseAll();
  else if (PHASE === "check") {
    await referenceSteps();
    await cpiShapeCheck();
  }
  else if (PHASE === "trading") await phaseTrading();
  else await phaseFinal();
} catch (e) {
  aborted = true;
  console.log(`[ABORT] ${errText(e)}`);
}
run.phases[PHASE]!.finishedAt = new Date().toISOString();
save();
const cov = run.coverage;
const by = (h: Coverage) => ALL_INSTRUCTIONS.filter((i) => cov[i]?.how === h);
console.log(`\ncoverage of ${ALL_INSTRUCTIONS.length} instructions:`);
for (const h of ["live", "reference", "deferred", "skipped", "failed"] as Coverage[]) if (by(h).length) console.log(`  ${h.padEnd(9)} ${by(h).join(", ")}`);
if (PHASE !== "check") console.log(`wrote ${OUT}`);
process.exit(exitCode(run.steps, FIRST_STEP, aborted));
