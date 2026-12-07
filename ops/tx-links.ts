// Writes docs/TX-LINKS.md: every devnet transaction that touches the embr program and its Phoenix
// markets (demo months, the listed real months), sorted into plain categories with Solana Explorer
// links, plus the labelled steps of the last E2E run and the pinned proofs in the address book.
//
//   bun ops/tx-links.ts [--out docs/TX-LINKS.md] [--max 12] [--no-cache] [--live-book <path>]
//
// The keeper rolls demo months and keeps them in its own address book (on the box); the Mac copy
// that ops/standby/archive-sync.sh refreshes is merged in when present (--live-book overrides), so
// the current demo markets and their users' limit orders are scanned too.
//
// Read-only: it only calls getSignaturesForAddress and getTransaction. RPC: EMBR_RPC_URL, else the
// Helius devnet URL from the macOS keychain, else public devnet (the URL is never printed).
// Finalized transactions are cached in ~/.cache/embr/tx-links.json so re-runs are cheap.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { rpcUrl, scrub } from "../apps/keeper/src/env";
import { monthLabel } from "../packages/client/src/format";

const ROOT = join(import.meta.dir, "..");
const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const OUT = resolve(ROOT, arg("--out") ?? "docs/TX-LINKS.md");
const MAX = Number(arg("--max") ?? 12);
const NO_CACHE = process.argv.includes("--no-cache");
const CACHE = join(homedir(), ".cache/embr/tx-links.json");

const book = JSON.parse(readFileSync(join(ROOT, "ops/addresses.devnet.json"), "utf8"));
const LIVE_BOOK = arg("--live-book") ?? join(homedir(), ".config/embr/standby/keeper-sync/addresses.devnet.json");
if (arg("--live-book") && !existsSync(LIVE_BOOK)) throw new Error(`--live-book ${LIVE_BOOK} does not exist`);
const live = existsSync(LIVE_BOOK) ? JSON.parse(readFileSync(LIVE_BOOK, "utf8")) : null;
if (!live) console.warn(`tx-links: no live keeper address book at ${LIVE_BOOK}; only the seed's demo months are scanned`);
if (live) {
  // demo months: the keeper's book is newer (it rolls them); keep the seed's months it no longer holds
  const byLabel = new Map<string, any>();
  for (const m of Object.values(book.demo?.months ?? {}) as any[]) byLabel.set(m.label, m);
  for (const m of Object.values(live.demo?.months ?? {}) as any[]) byLabel.set(m.label, { ...byLabel.get(m.label), ...m });
  book.demo = { ...(book.demo ?? {}), months: Object.fromEntries([...byLabel.values()].map((m) => [m.label, m])) };
  book.listed = { ...(book.listed ?? {}), ...(live.listed ?? {}) };
  book.tombstoned = { ...(book.tombstoned ?? {}), ...(live.tombstoned ?? {}) };
}
const lastRunPath = join(ROOT, "ops/e2e/last-run.json");
const lastRun = existsSync(lastRunPath) ? JSON.parse(readFileSync(lastRunPath, "utf8")) : null;

const PROGRAM: string = book.program;
const PHOENIX: string = book.phoenix;
const CRE_PROOF = "wy8ZLTmUqaqESSuuy3FPqmapFnPRga57nKnVEL6h28pjaFgzGeebCUquY4xEMtqDxbxhaTz4SjbcnRauxX8chPC";
const tx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const addr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
const short = (s: string) => `${s.slice(0, 6)}...${s.slice(-4)}`;
const link = (s: string) => `[${short(s)}](${tx(s)})`;
const alink = (a: string) => `[${short(a)}](${addr(a)})`;

// ------------------------------------------------------------------ RPC

const URL_ = rpcUrl();
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(URL_, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`http ${r.status}`);
      const j = (await r.json()) as { result?: T; error?: unknown };
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j.result as T;
    } catch (e) {
      if (attempt >= 5) throw new Error(scrub(`${method} failed: ${(e as Error).message}`));
      await Bun.sleep(400 * 2 ** attempt);
    }
  }
}

type SigInfo = { signature: string; slot: number; blockTime: number | null; err: unknown; confirmationStatus?: string };
async function allSignatures(address: string): Promise<SigInfo[]> {
  const out: SigInfo[] = [];
  let before: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await rpc<SigInfo[]>("getSignaturesForAddress", [address, { limit: 1000, before, commitment: "confirmed" }]);
    out.push(...res);
    if (res.length < 1000) break;
    before = res[res.length - 1]!.signature;
  }
  return out;
}

// ------------------------------------------------------------------ decoding

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58first(s: string): number | null {
  // first byte of a base58 string (enough to read a Phoenix tag)
  let n = 0n;
  for (const c of s) {
    const v = B58.indexOf(c);
    if (v < 0) return null;
    n = n * 58n + BigInt(v);
  }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  if (zeros > 0) return 0;
  if (n === 0n) return null;
  const hex = n.toString(16);
  return parseInt((hex.length % 2 ? "0" : "") + hex.slice(0, hex.length % 2 ? 1 : 2), 16);
}

const disc = (name: string) => createHash("sha256").update(`event:${name}`).digest().subarray(0, 8).toString("hex");
const FIX_POSTED = disc("FixPosted");
const FIX_CARRIED = disc("FixCarried");

function bs58encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}

type Fix = { gpu: string; day: number; value: number; flags: number; carried: boolean };

/** Compact, cacheable view of one transaction. */
type Tx = {
  sig: string;
  slot: number;
  time: number | null;
  ok: boolean;
  payer: string;
  keys: string[];
  embr: string[]; // embr instruction names, in order
  phoenix: number[]; // Phoenix instruction tags (outer and inner)
  fixes: Fix[];
};

function compact(sig: string, t: any): Tx {
  const msg = t.transaction.message;
  const keys: string[] = [
    ...msg.accountKeys,
    ...(t.meta?.loadedAddresses?.writable ?? []),
    ...(t.meta?.loadedAddresses?.readonly ?? []),
  ];
  const logs: string[] = t.meta?.logMessages ?? [];
  const embr: string[] = [];
  const fixes: Fix[] = [];
  const stack: string[] = [];
  for (const l of logs) {
    const inv = /^Program (\w+) invoke \[\d+\]$/.exec(l);
    if (inv) {
      stack.push(inv[1]!);
      continue;
    }
    if (/^Program (\w+) (success|failed)/.test(l)) {
      stack.pop();
      continue;
    }
    if (stack[stack.length - 1] !== PROGRAM) continue;
    const ix = /^Program log: Instruction: (\w+)$/.exec(l);
    if (ix) embr.push(ix[1]!);
    const ev = /^Program data: (.+)$/.exec(l);
    if (ev) {
      const b = Buffer.from(ev[1]!, "base64");
      const d = b.subarray(0, 8).toString("hex");
      if (d === FIX_POSTED && b.length >= 54) {
        fixes.push({ gpu: bs58encode(b.subarray(8, 40)), day: b.readUInt32LE(40), value: b.readUInt32LE(44), flags: b[49]!, carried: false });
      } else if (d === FIX_CARRIED && b.length >= 48) {
        fixes.push({ gpu: bs58encode(b.subarray(8, 40)), day: b.readUInt32LE(40), value: b.readUInt32LE(44), flags: 0, carried: true });
      }
    }
  }
  const phoenix: number[] = [];
  const pIdx = keys.indexOf(PHOENIX);
  if (pIdx >= 0) {
    const all = [...msg.instructions, ...(t.meta?.innerInstructions ?? []).flatMap((x: any) => x.instructions)];
    for (const i of all) if (i.programIdIndex === pIdx) {
      const tag = b58first(i.data);
      if (tag !== null) phoenix.push(tag);
    }
  }
  return { sig, slot: t.slot, time: t.blockTime ?? null, ok: !t.meta?.err, payer: keys[0]!, keys, embr, phoenix, fixes };
}

// ------------------------------------------------------------------ fetch

const cache: Record<string, Tx> = !NO_CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};

const demoMonths = Object.values(book.demo?.months ?? {}) as any[];
/** Every series with Phoenix books, demo and listed, labelled once. */
type MonthRow = { label: string; series: string; longMarket?: string; shortMarket?: string; note: string };
const monthRows: MonthRow[] = [
  ...demoMonths.map((m) => ({ label: `dH100 ${m.label}`, series: m.series, longMarket: m.longMarket, shortMarket: m.shortMarket, note: m.tombstoned ? " (month over, book closed)" : "" })),
  ...(Object.values(book.listed ?? {}) as any[]).map((v) => ({ label: `${v.gpu} ${monthLabel(v.month)}`, series: v.series, longMarket: v.longMarket, shortMarket: v.shortMarket, note: " (open book)" })),
];
const markets = new Map<string, string>();
for (const m of monthRows) {
  if (m.longMarket) markets.set(m.longMarket, `${m.label} Long/tUSD`);
  if (m.shortMarket) markets.set(m.shortMarket, `${m.label} Short/tUSD`);
}
for (const [k, v] of Object.entries(book.markets ?? {}) as [string, any][]) {
  if (v?.longMarket) markets.set(v.longMarket, `${k} Long/tUSD`);
  if (v?.shortMarket) markets.set(v.shortMarket, `${k} Short/tUSD`);
}

const sources = [PROGRAM, ...markets.keys()];
const sigs = new Map<string, SigInfo>();
{
  const left = [...sources];
  const lister = async () => {
    for (let a = left.shift(); a; a = left.shift()) for (const s of await allSignatures(a)) sigs.set(s.signature, s);
  };
  await Promise.all(Array.from({ length: 4 }, lister));
}

const todo = [...sigs.values()].filter((s) => !cache[s.signature]);
let fetched = 0;
const queue = [...todo];
async function worker() {
  for (let s = queue.shift(); s; s = queue.shift()) {
    const t = await rpc<any>("getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
    if (!t) continue;
    const c = compact(s.signature, t);
    if (s.confirmationStatus === "finalized") cache[s.signature] = c;
    else (cache as any)[`~${s.signature}`] = c; // not cached on disk below
    fetched++;
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
const txs: Tx[] = [...sigs.keys()].map((s) => cache[s] ?? (cache as any)[`~${s}`]).filter(Boolean);
mkdirSync(dirname(CACHE), { recursive: true });
writeFileSync(CACHE, JSON.stringify(Object.fromEntries(Object.entries(cache).filter(([k]) => !k.startsWith("~")))));

// ------------------------------------------------------------------ classify

const gpuName = new Map<string, string>();
for (const [name, g] of Object.entries(book.gpus) as [string, any][]) gpuName.set(g.address, name);
// A demo index (flag `demo` in the address book, or an id starting with "d", like dH100) is posted
// by the keeper's demo role, not by the standby keeper.
const isDemoGpu = (name: string, g: any) => !!g.demo || name.startsWith("d");
const realGpus = new Set(Object.entries(book.gpus).filter(([n, g]: any) => !isDemoGpu(n, g)).map(([, g]: any) => g.address as string));
const keeper: string = book.keys.keeper;
// our own operator keys: their Phoenix orders are market making, not users' limit orders
const ours = new Set<string>(Object.values(book.keys ?? {}) as string[]);

function civil(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}
const usd = (micro: number) => `$${(micro / 1e6).toFixed(2)}`;
const when = (t: Tx) => (t.time ? new Date(t.time * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "?");

type Cat = { key: string; title: string; why: string; rows: { t: Tx; what: string }[] };
const cats: Cat[] = [];
const cat = (key: string, title: string, why: string) => {
  const c: Cat = { key, title, why, rows: [] };
  cats.push(c);
  return c;
};
const C = {
  realFix: cat("realFix", "Daily price: real H100 / H200 / B200 fixes", "One fix per GPU per UTC day, from posted cloud list prices. Written by the CRE workflow (flag CRE) or by the standby keeper."),
  creFix: cat("creFix", "Daily price written by the Chainlink CRE workflow (on_report)", "The CRE workflow (CRE CLI `simulate --broadcast`, Chainlink's mock forwarder on devnet, not a live DON) recomputes the published evidence file and writes the fix through the forwarder into `on_report`."),
  demoFix: cat("demoFix", "Demo clock fixes (dH100, 10-minute days)", "The demo index replays seeded real H100 prices from Oct 2026, one day every 600 seconds, so a whole month of daily pay fits in a few hours. Posted by the keeper's demo role (demo keeper). Labelled demo everywhere."),
  carry: cat("carry", "Carried days", "A day with too few fresh clouds is carried: the previous value, marked CARRIED."),
  phoenixEmbr: cat("phoenixEmbr", "Phoenix trades inside an embr transaction", "A Phoenix Swap and an embr instruction in one transaction: a sentence trade (buy + `stream_out` for daily pay), an exit (`unstream` + sell), or a program CPI from the Exec PDA (`execute_intent`, `agent_trade`, `approve_trade`)."),
  phoenixSwap: cat("phoenixSwap", "Phoenix swaps on embr markets", "Plain Phoenix Swaps (IOC) against the keeper's quotes."),
  limits: cat("limits", "Limit orders on Phoenix (Pro)", "A user's own resting order on an open book: placed (a crossing order takes what is on offer at its price straight to the wallet and leaves the rest waiting), cancelled (the escrow comes back), or its filled hours withdrawn. The first order on a market also claims the wallet's seat there."),
  quotes: cat("quotes", "Keeper quotes (Phoenix maker orders)", "The keeper mints pairs and posts bids and asks; these are its order placements and cancels."),
  intents: cat("intents", "\"If...\" triggers (intents)", "Escrowed in the program; anyone can execute once the posted price meets the trigger."),
  agent: cat("agent", "AI agent pocket", "Budget, cap per trade, trades per day and end time, enforced on-chain by `AgentAllowance`."),
  faucet: cat("faucet", "Faucet (tUSD test dollars + a little devnet SOL)", "Drips paid by our faucet operator key."),
  claims: cat("claims", "Daily pay (claims)", "`claim` / `claim_many`: anyone can press it, money only goes to each position's stored payee."),
  positions: cat("positions", "Pairs, positions and settlement", "mint / redeem a Long + Short pair, open a daily position, exit, settle."),
  markets: cat("markets", "Phoenix market setup and cleanup", "Market creation, seats, status changes, `set_markets`, tombstones."),
  admin: cat("admin", "Setup and admin", "Program initialisation, roles, GPU registration, series listing, keeper float."),
  failed: cat("failed", "Refused transactions", "Transactions that landed but failed (a guard said no). Shown for honesty."),
};

const IX: Record<string, Cat> = {
  OnReport: C.creFix, PostFix: C.demoFix, CarryFix: C.carry,
  CreateIntent: C.intents, CancelIntent: C.intents, ExpireIntent: C.intents, ExecuteIntent: C.intents,
  CreateAllowance: C.agent, UpdateAllowance: C.agent, AgentTrade: C.agent, RequestApproval: C.agent,
  ApproveTrade: C.agent, CloseApproval: C.agent, RevokeAllowance: C.agent,
  Faucet: C.faucet, Claim: C.claims, ClaimMany: C.claims,
  MintPair: C.positions, RedeemPair: C.positions, StreamOut: C.positions, Unstream: C.positions,
  Settle: C.positions, SetPayout: C.positions, Sync: C.positions, ReclaimPositionRent: C.positions,
  SetMarkets: C.markets,
  Initialize: C.admin, SetRoles: C.admin, SetFaucetParams: C.admin, RegisterGpu: C.admin,
  SetPosters: C.admin, ListSeries: C.admin, MintFloat: C.admin,
};
const SWAP_TAGS = new Set([0, 1]);
const QUOTE_TAGS = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 17]);
// a user's order life: place (2, 3), reduce (4, 5), cancel (6 to 11), withdraw fills (12), deposit (13)
const LIMIT_TAGS = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
// a user's first order claims a seat through the Seat Manager (request seat + approve it): part of
// that order, not market setup
const SEAT_CLAIM_TAGS = new Set([104, 105]);
const SETUP_TAGS = new Set([14, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109]);

const PHOENIX_NAMES: Record<number, string> = {
  2: "place limit order", 3: "place limit order", 4: "reduce order", 5: "reduce order",
  6: "cancel all orders", 7: "cancel all orders", 8: "cancel orders", 9: "cancel orders",
  10: "cancel orders by id", 11: "cancel orders by id", 12: "withdraw funds", 13: "deposit funds",
  14: "request seat", 16: "post quotes", 17: "post quotes", 100: "initialize market",
  101: "claim authority", 102: "name successor", 103: "change market status", 104: "change seat status",
  105: "request seat (authorized)", 106: "evict seat", 107: "force cancel orders", 108: "collect fees",
  109: "change fee recipient",
};
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

for (const t of [...txs].sort((a, b) => (a.slot - b.slot) || a.sig.localeCompare(b.sig))) {
  const parts: string[] = [...new Set(t.embr.map(snake))];
  const swap = t.phoenix.some((x) => SWAP_TAGS.has(x));
  if (swap) parts.push("Phoenix swap");
  const pNames = [...new Set(t.phoenix.filter((x) => !SWAP_TAGS.has(x) && x !== 15).map((x) => PHOENIX_NAMES[x] ?? `Phoenix tag ${x}`))];
  const what = [...parts, ...(t.embr.length ? [] : pNames)].join(" + ") || "other";
  if (!t.ok) {
    C.failed.rows.push({ t, what });
    continue;
  }
  const placed = new Set<Cat>();
  const put = (c: Cat, w = what) => {
    if (placed.has(c)) return;
    placed.add(c);
    c.rows.push({ t, what: w });
  };
  for (const f of t.fixes) {
    const g = gpuName.get(f.gpu) ?? short(f.gpu);
    const who = f.carried ? " (carried)" : f.flags & 2 ? " (CRE)" : realGpus.has(f.gpu) ? " (standby keeper)" : " (demo keeper)";
    const w = `${g} ${civil(f.day)} ${usd(f.value)}${who}${f.flags & 1 ? " LATE" : ""}`;
    if (realGpus.has(f.gpu)) put(C.realFix, w);
    if (f.carried) put(C.carry, w);
    else if (f.flags & 2) put(C.creFix, w);
    else if (!realGpus.has(f.gpu)) put(C.demoFix, w);
  }
  if (swap && t.embr.length) put(C.phoenixEmbr);
  else if (swap) put(C.phoenixSwap, `${what}${t.payer === keeper ? " (keeper)" : ""}`);
  for (const n of t.embr) {
    const c = IX[n];
    if (c && !(t.fixes.length && (c === C.creFix || c === C.demoFix || c === C.carry))) put(c);
  }
  const userOrder = t.phoenix.some((x) => LIMIT_TAGS.has(x)) && !swap && !ours.has(t.payer);
  if (userOrder) put(C.limits, `${what.replace("request seat (authorized) + change seat status", "claim a seat")} (wallet ${short(t.payer)})`);
  else if (t.phoenix.some((x) => QUOTE_TAGS.has(x)) && !swap) put(C.quotes);
  if (t.phoenix.some((x) => SETUP_TAGS.has(x) && !(userOrder && SEAT_CLAIM_TAGS.has(x)))) put(C.markets);
  if (!placed.size && !t.embr.length && !t.phoenix.length) continue;
}

// ------------------------------------------------------------------ write

const L: string[] = [];
const now = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
L.push("# embr on devnet: transaction links");
L.push("");
L.push(`Generated by \`bun ops/tx-links.ts\` on ${now} from devnet history (every transaction that touches the program \`${short(PROGRAM)}\` and its Phoenix markets: the demo months and the listed real months), \`ops/addresses.devnet.json\`${live ? " merged with the keeper's live address book" : ""} and \`ops/e2e/last-run.json\`. Devnet only; amounts are tUSD, the embr test dollar. Re-run it any time; nothing here is hand-edited.`);
L.push("");
L.push(`Scanned ${sigs.size} signatures (${fetched} fetched now, the rest from the local cache).`);
L.push("");

L.push("## Key accounts");
L.push("");
L.push("| What | Address |");
L.push("|---|---|");
L.push(`| embr program | [${PROGRAM}](${addr(PROGRAM)}) |`);
L.push(`| Config | ${alink(book.config)} |`);
for (const [name, g] of Object.entries(book.gpus) as [string, any][]) {
  L.push(`| GpuIndex ${name}${g.demo ? " (demo clock, 600 s days)" : ""} | ${alink(g.address)} |`);
}
L.push(`| tUSD mint (embr test dollar) | ${alink(book.tusd.mint)} |`);
L.push(`| Exec PDA (program trading authority for Phoenix CPI) | ${alink(book.exec)} |`);
L.push(`| CRE forwarder authority (mock forwarder) | ${alink(book.cre.forwarderAuthority)} |`);
for (const m of monthRows) {
  L.push(`| Series ${m.label} | ${alink(m.series)} |`);
  if (m.longMarket) L.push(`| Phoenix market ${m.label} Long/tUSD${m.note} | ${alink(m.longMarket)} |`);
  if (m.shortMarket) L.push(`| Phoenix market ${m.label} Short/tUSD${m.note} | ${alink(m.shortMarket)} |`);
}
L.push(`| Phoenix program | ${alink(PHOENIX)} |`);
L.push("");

L.push("## Start here");
L.push("");
const firstReal = C.realFix.rows[0];
if (firstReal) {
  L.push(`- **First real fix:** ${firstReal.what}, ${when(firstReal.t)}: ${link(firstReal.t.sig)}`);
} else {
  const g = book.gpus.H100;
  L.push(`- **First real fix:** not posted yet. The real H100 / H200 / B200 indexes start with UTC day ${civil(g.firstDay)}; a day can only be posted after it ends, so the first real fix lands after 00:00 UTC on ${civil(g.firstDay + 1)}. Re-run this script after that.`);
}
L.push(`- **Fix written by the Chainlink CRE workflow:** dH100 day 2026-10-01 through the mock forwarder into \`on_report\`: ${link(CRE_PROOF)}`);
const firstSentence = C.phoenixEmbr.rows[0];
if (firstSentence) L.push(`- **Sentence trade (Phoenix buy + \`stream_out\` in one transaction):** ${link(firstSentence.t.sig)}`);
const firstClaim = C.claims.rows[0];
if (firstClaim) L.push(`- **Daily pay collected (\`${firstClaim.what}\`):** ${link(firstClaim.t.sig)}`);
// prefer one the keeper sent for someone else's trigger (execute_intent is open to any wallet;
// the tokens always go to the trigger's owner)
const execs = C.intents.rows.filter((r) => r.t.embr.includes("ExecuteIntent"));
const exec = execs.filter((r) => r.t.payer === keeper).pop() ?? execs[0];
const execBy = exec?.t.payer === keeper ? "sent by the keeper" : `sent by ${short(exec?.t.payer ?? "")}`;
L.push(exec ? `- **An "If..." trigger executed on devnet (\`execute_intent\`, ${execBy}; any wallet may send it, the bought tokens go to the trigger's owner; Phoenix CPI from a PDA):** ${link(exec.t.sig)}` : "- **An \"If...\" trigger executed on devnet:** not on devnet yet (the program binary on devnet predates the Phoenix CPI paths; they pass in LiteSVM against the real Phoenix binary).");
const lim = C.limits.rows.find((r) => r.t.phoenix.some((x) => x === 2 || x === 3));
if (lim) L.push(`- **A Pro limit order on an open Phoenix book (${lim.what}):** ${link(lim.t.sig)}`);
const at = C.agent.rows.find((r) => r.t.embr.includes("AgentTrade"));
L.push(at ? `- **An AI agent trade inside its on-chain caps:** ${link(at.t.sig)}` : "- **An AI agent trade on devnet:** not on devnet yet (same reason; allowance create / update / approval request / revoke are live below).");
L.push("");

for (const c of cats) {
  if (!c.rows.length) continue;
  L.push(`## ${c.title}`);
  L.push("");
  L.push(c.why);
  L.push("");
  const rows = c.rows;
  const shown = rows.length > MAX ? [rows[0], ...rows.slice(-(MAX - 1))] : rows;
  L.push(`${rows.length} transaction(s)${rows.length > MAX ? `; the first and the latest ${MAX - 1} shown` : ""}.`);
  L.push("");
  L.push("| When | What | Transaction |");
  L.push("|---|---|---|");
  for (const r of shown) if (r) L.push(`| ${when(r.t)} | ${r.what.replace(/\|/g, "/")} | ${link(r.t.sig)} |`);
  L.push("");
}

if (lastRun?.steps?.length) {
  L.push("## The last end-to-end run (`bun ops/e2e.ts`)");
  L.push("");
  const started = (lastRun.steps as any[]).map((x) => x.at).filter(Boolean).sort()[0] as string | undefined;
  L.push(`A fresh test wallet ${alink(lastRun.wallet)} and a fresh agent key ran every instruction it can on devnet${started ? ` (started ${started.replace("T", " ").slice(0, 16)} UTC)` : ""}. \`live\` = sent by the run, \`reference\` = the live system's own transaction plus a simulated refusal for the test wallet, \`skipped\` / \`deferred\` = not run yet (reason in ops/e2e/README.md).`);
  L.push("");
  L.push("| Step | How | Transaction |");
  L.push("|---|---|---|");
  for (const s of lastRun.steps) {
    const sig = s.signature as string | undefined;
    const how = s.ok || s.how === "skipped" || s.how === "deferred" ? s.how : `${s.how} (failed)`;
    L.push(`| ${String(s.step).replace(/\|/g, "/")} | ${how} | ${sig ? link(sig) : "none"} |`);
  }
  L.push("");
}

L.push("## Pinned in the address book");
L.push("");
L.push("| What | Transaction |");
L.push("|---|---|");
for (const [k, v] of Object.entries(book.sigs ?? {})) L.push(`| bootstrap: ${k.replace(/_\d{10,}$/, "")} | ${link(v as string)} |`);
for (const m of demoMonths) for (const [k, v] of Object.entries(m.sigs ?? {})) L.push(`| demo ${m.label}: ${k} | ${link(v as string)} |`);
for (const [k, v] of Object.entries(book.proofs ?? {})) if (k !== "note") L.push(`| proof: ${k} | ${link(v as string)} |`);
for (const [mkt, t] of Object.entries(book.tombstoned ?? {}) as [string, any][]) {
  for (const [k, v] of Object.entries(t.sigs ?? {})) L.push(`| tombstoned market ${short(mkt)}: ${k} | ${link(v as string)} |`);
}
L.push("");

writeFileSync(OUT, L.join("\n"));
const counts = cats.filter((c) => c.rows.length).map((c) => `${c.key}=${c.rows.length}`).join(" ");
console.log(`tx-links: ${sigs.size} signatures, ${fetched} fetched, wrote ${OUT.replace(ROOT + "/", "")} (${counts})`);
