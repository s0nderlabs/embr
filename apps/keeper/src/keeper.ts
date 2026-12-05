// The keeper: one process, four roles on one timer (docs/DESIGN.md sections 3, 5, 8).
//   demo     post dH100 fixes every 600 s from the H100 seed, list months, create markets, roll
//   maker    quote both Phoenix markets of every live series around fair value, inside the cone
//   crank    claim_many for positions with claimable >= $0.01, largest first, batched
//   intents  after each fix, execute triggered intents (NotImplemented until lane A lands)
import { AccountRole, address, type Instruction, type KeyPairSigner } from "@solana/kit";
import { math } from "@embr/client";
import * as phx from "@embr/phoenix";
import { loadBook, updateBook, type DemoMonth } from "./addresses";
import { chainNow, getAccount, getAccounts, loadSigner, rentExempt, sendTx, sleep, tokenBalances, TxError } from "./chain";
import { chunk, pickClaims } from "./claims";
import { dueDays, loadSeed, mintSeed, monthLabel, seedFor, wantedMonths, type SeedPoint } from "./demo";
import {
  allIntents,
  fetchConfig,
  fetchGpuAt,
  fetchGpusAt,
  fetchSeries,
  g,
  gpuPda,
  hexBytes,
  kitIx,
  newestFix,
  openPositions,
  positionPda,
  seriesOf,
  seriesPda,
  syncedState,
  type GpuIndex,
  type Series,
} from "./embr";
import { keeperEnv, type KeeperEnv } from "./env";
import { ensureMarket, marketSeed, marketStatus, tombstoneMarket } from "./markets";
import { bidCost, fitLevels, seriesQuotes, type Level } from "./quote";
import { ata, createAccountWithSeed, createAtaIdempotent, decodeMint, initializeMint2, MINT_SIZE, seededAddress, TOKEN_PROGRAM } from "./spl";

const DEFAULT_KEY = "11111111111111111111111111111111";
const NOT_IMPLEMENTED = 6047;
/** execute_intent errors that can never clear for this intent: MonthFinal, BadMarket. */
const PERMANENT_INTENT_ERRORS = new Set([6021, 6016]);
const DAY_NOT_NEXT = 6005;
const log = (role: string, ...a: unknown[]) => console.log(new Date().toISOString(), `[${role}]`, ...a);

interface LiveSeries {
  address: string;
  data: Series;
  gpu: string;
}

export class Keeper {
  env: KeeperEnv;
  keeper!: KeyPairSigner;
  admin: KeyPairSigner | null = null;
  usdMint = "";
  seed: SeedPoint[] = [];
  demoGpu = "";
  gpus: string[] = [];
  lastQuote = new Map<string, { at: number; key: string }>();
  intentBackoff = new Map<string, number>();
  lastFixSeen = new Map<string, number>();
  lastCrank = 0;
  lastIntents = 0;
  atasReady = new Set<string>();
  /** GpuIndex accounts read once per tick (empty outside a tick: callers then fetch). */
  gis = new Map<string, GpuIndex | null>();
  /** Demo months whose roll is done (checked on chain), and roll retry times after a failure. */
  rolled = new Set<string>();
  rollRetryAt = new Map<string, number>();

  constructor(env = keeperEnv()) {
    this.env = env;
  }

  async init() {
    this.keeper = await loadSigner(this.env.keeperKey);
    try {
      this.admin = await loadSigner(this.env.adminKey);
    } catch {
      log("init", "no admin key: demo listing/markets/roll disabled");
    }
    const cfg = await fetchConfig();
    if (!cfg) throw new Error("embr not initialized (run ops/bootstrap.ts)");
    this.usdMint = cfg.usdMint;
    this.seed = loadSeed("H100");
    this.demoGpu = await gpuPda(this.env.demoGpu);
    const book = loadBook();
    this.gpus = [...new Set([...Object.values(book.gpus).map((x) => x.address), this.demoGpu])];
    log("init", `keeper ${this.keeper.address}, admin ${this.admin?.address ?? "-"}, roles ${[...this.env.roles].join(",")}`);
  }

  has(role: string) {
    return this.env.roles.has(role);
  }

  // ------------------------------------------------------------------------------- main loop

  /** The tick's cached GpuIndex, else a fresh read (one-off callers such as ops/crank-anyone). */
  async gpu(addr: string): Promise<GpuIndex | null> {
    return this.gis.has(addr) ? this.gis.get(addr)! : fetchGpuAt(addr);
  }

  async tick() {
    try {
      await this.tickInner();
    } finally {
      this.gis.clear();
    }
  }

  async tickInner() {
    const now = await chainNow();
    let fixed = false;
    if (this.has("demo")) fixed = await this.safe("demo", () => this.demoFixes(now), false);
    // one read of every index per tick (after the demo fixes, so it sees them)
    this.gis = await fetchGpusAt(this.gpus);
    // detect new fixes on any index (the CRE / standby posters may post the real ones)
    for (const gpu of this.gpus) {
      const gi = this.gis.get(gpu);
      const nf = gi ? newestFix(gi) : null;
      if (nf && this.lastFixSeen.get(gpu) !== nf.day) {
        if (this.lastFixSeen.has(gpu)) fixed = true;
        this.lastFixSeen.set(gpu, nf.day);
      }
    }
    if (this.has("demo") && this.admin) await this.safe("demo", () => this.demoMonths(now), undefined);
    const live = await this.safe("scan", () => this.liveSeries(), [] as LiveSeries[]);
    if (fixed) await this.safe("sync", () => this.syncAll(live, now), undefined);
    if (this.has("maker")) {
      for (const s of live) await this.safe("maker", () => this.quoteSeries(s, now, fixed), undefined);
    }
    if (this.has("crank") && (fixed || now - this.lastCrank >= 300)) {
      for (const s of live) await this.safe("crank", () => this.crankSeries(s, now), undefined);
      this.lastCrank = now;
    }
    if (this.has("intents") && (fixed || now - this.lastIntents >= 600)) {
      await this.safe("intents", () => this.runIntents(now), undefined);
      this.lastIntents = now;
    }
    if (this.has("demo") && this.admin && this.env.demoRoll) {
      for (const s of live) if (s.gpu === this.demoGpu) await this.safe("roll", () => this.rollIfFinal(s, now), undefined);
    }
  }

  async run() {
    await this.init();
    for (;;) {
      const t0 = Date.now();
      await this.safe("tick", () => this.tick(), undefined);
      const wait = this.env.tickSecs * 1000 - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
    }
  }

  async safe<T>(role: string, f: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await f();
    } catch (e) {
      log(role, "error:", e instanceof TxError ? e.message : String((e as Error)?.message ?? e).slice(0, 400));
      return fallback;
    }
  }

  // ------------------------------------------------------------------------------- demo: fixes

  /** Posts every ended, unposted demo day from the H100 seed (oldest first). */
  async demoFixes(now: number): Promise<boolean> {
    const gi = await fetchGpuAt(this.demoGpu);
    if (!gi) return false;
    const days = dueDays(gi, now - this.env.demoPostDelaySecs, 6);
    let posted = 0;
    for (const d of days) {
      const p = seedFor(this.seed, gi.epochDay, d);
      const ix = g.getPostFixInstruction({
        poster: this.keeper,
        gpuIndex: address(this.demoGpu),
        day: d,
        values: p.values,
        heldMask: p.held_mask,
        evidenceHash: hexBytes(p.evidence_hash),
      });
      const c = math.civilFromDays(d);
      let sig: string;
      try {
        sig = await sendTx(`post_fix dH100 ${c.y}-${c.m}-${c.d} (seed ${p.day}, $${(p.value_u / 1e6).toFixed(2)})`, this.keeper, [ix]);
      } catch (e) {
        if (e instanceof TxError && e.info.custom === DAY_NOT_NEXT) {
          log("demo", `day ${c.y}-${c.m}-${c.d} already posted (CRE or the standby poster landed first)`);
          return true;
        }
        throw e;
      }
      posted++;
      updateBook((b) => {
        const f = ((b.demo as any).fixes ??= {}) as Record<string, string>;
        f[String(d)] = sig;
        const keys = Object.keys(f).map(Number).sort((a, b2) => a - b2);
        while (keys.length > 40) delete f[String(keys.shift())];
      });
    }
    return posted > 0;
  }

  // ------------------------------------------------------------------------------- demo: months

  /** Lists the wanted demo months (mints + list_series in one atomic tx), markets, set_markets. */
  async demoMonths(now: number) {
    const gi = await this.gpu(this.demoGpu);
    if (!gi) return;
    for (const month of wantedMonths(gi, now, this.env.listLeadDays)) {
      await this.ensureDemoMonth(gi, month);
    }
  }

  async ensureDemoMonth(gi: GpuIndex, month: number) {
    const admin = this.admin!;
    const label = `${this.env.demoGpu} ${monthLabel(month)}`;
    const series = await seriesPda(this.demoGpu, month);
    const longSeed = mintSeed(this.env.demoGpu, month, "L");
    const shortSeed = mintSeed(this.env.demoGpu, month, "S");
    const longMint = await seededAddress(this.keeper.address, longSeed, TOKEN_PROGRAM);
    const shortMint = await seededAddress(this.keeper.address, shortSeed, TOKEN_PROGRAM);
    const known = loadBook().demo.months[String(month)];
    const rec: DemoMonth = { month, label: monthLabel(month), series, longMint, shortMint, ...known, sigs: { ...known?.sigs } };
    // write the book only when this month's record is new or changed (not every tick)
    let dirty = !known || known.series !== series || known.longMint !== longMint || known.shortMint !== shortMint;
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
          createAccountWithSeed({ payer: this.keeper.address, newAccount: m, base: this.keeper.address, seed, lamports: rent, space: MINT_SIZE, owner: TOKEN_PROGRAM }),
          initializeMint2({ mint: m, decimals: 6, mintAuthority: series, freezeAuthority: null }),
        );
      }
      ixs.push(
        await g.getListSeriesInstructionAsync({
          rentPayer: this.keeper,
          gpuIndex: address(this.demoGpu),
          series: address(series),
          longMint: address(longMint),
          shortMint: address(shortMint),
          usdMint: address(this.usdMint),
          month,
        }),
      );
      try {
        rec.sigs!.list = await sendTx(`list_series ${label}`, this.keeper, ixs);
        dirty = true;
      } catch (e) {
        if (e instanceof TxError && e.info.custom !== null) {
          log("demo", `${label} not listable yet (custom ${e.info.custom})`);
          return;
        }
        throw e;
      }
      s = await fetchSeries(series);
      if (!s) return;
      log("demo", `${label} listed: floor $${(s.floor / 1e6).toFixed(2)} cap $${(s.cap / 1e6).toFixed(2)} x0 $${(s.x0 / 1e6).toFixed(2)} grade ${["RULE", "STALE", "SEEDED"][s.bandGrade]}`);
    }
    if (dirty) {
      updateBook((b) => {
        const cur = b.demo.months[String(month)];
        b.demo.months[String(month)] = { ...rec, ...cur, series, longMint, shortMint, sigs: { ...rec.sigs, ...cur?.sigs } };
      });
    }
    if (s.k >= s.n) return; // final: never open markets for a finished month
    if (s.longMarket === DEFAULT_KEY || s.shortMarket === DEFAULT_KEY) {
      const L = await ensureMarket({ authority: admin, maker: this.keeper.address, baseMint: longMint, quoteMint: this.usdMint, seed: marketSeed(this.env.demoGpu, month, "L"), label: `${label} Long` });
      const S = await ensureMarket({ authority: admin, maker: this.keeper.address, baseMint: shortMint, quoteMint: this.usdMint, seed: marketSeed(this.env.demoGpu, month, "S"), label: `${label} Short` });
      const sig = await sendTx(`set_markets ${label}`, admin, [
        await g.getSetMarketsInstructionAsync({ admin, series: address(series), longMarket: address(L.market), shortMarket: address(S.market) }),
      ]);
      updateBook((b) => {
        const m = b.demo.months[String(month)]!;
        m.longMarket = L.market;
        m.shortMarket = S.market;
        m.marketsSet = true;
        m.sigs = { ...m.sigs, ...prefix("long_", L.sigs), ...prefix("short_", S.sigs), set_markets: sig };
      });
    }
  }

  // ------------------------------------------------------------------------------- series scan + sync

  async liveSeries(): Promise<LiveSeries[]> {
    const out: LiveSeries[] = [];
    for (const gpu of this.gpus) {
      for (const s of await seriesOf(gpu)) out.push({ address: s.address, data: s.data, gpu });
    }
    return out;
  }

  async syncAll(live: LiveSeries[], now: number) {
    for (const s of live) {
      if (s.data.k >= s.data.n) continue;
      const gi = await this.gpu(s.gpu);
      if (!gi) continue;
      const st = syncedState(s.data, gi, now);
      if (st.k === s.data.k) continue;
      await sendTx(`sync ${s.address.slice(0, 6)} k ${s.data.k} -> ${st.k}`, this.keeper, [
        g.getSyncInstruction({ gpuIndex: address(s.gpu), series: address(s.address), maxDays: 255 }),
      ]);
      const fresh = await fetchSeries(s.address);
      if (fresh) s.data = fresh;
    }
  }

  // ------------------------------------------------------------------------------- maker

  async ensureAtas(mints: string[]) {
    const need = mints.filter((m) => !this.atasReady.has(m));
    if (!need.length) return;
    const accts = await getAccounts(need.map((m) => ata(this.keeper.address, m)));
    const missing = need.filter((_, i) => !accts[i]);
    if (missing.length) {
      await sendTx("keeper ATAs", this.keeper, missing.map((mint) => createAtaIdempotent({ payer: this.keeper.address, owner: this.keeper.address, mint })));
    }
    for (const m of need) this.atasReady.add(m);
  }

  async quoteSeries(s: LiveSeries, now: number, fixed: boolean) {
    const sd = s.data;
    if (sd.longMarket === DEFAULT_KEY || sd.shortMarket === DEFAULT_KEY) return;
    const gi = await this.gpu(s.gpu);
    if (!gi) return;
    const st = syncedState(sd, gi, now);
    const nf = newestFix(gi);
    const x = BigInt(nf?.value ?? sd.lastX);
    const q = seriesQuotes(st, x, {
      spreadBps: this.env.spreadBps,
      levels: this.env.levels,
      levelSize: this.env.levelSize,
      levelStepTicks: this.env.levelStepTicks,
    });
    const key = JSON.stringify([q.long.bids, q.long.asks, q.short.bids, q.short.asks], (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const prev = this.lastQuote.get(s.address);
    if (!fixed && prev && prev.key === key && now - prev.at < this.env.quoteRefreshSecs) return;

    await this.ensureAtas([sd.longMint, sd.shortMint, this.usdMint]);
    // both market accounts and the three wallet balances, read once and shared with the top-up
    const markets = (await getAccounts([sd.longMarket, sd.shortMarket])).map((a) => (a ? phx.decodeMarket(a.data, { depth: 0 }) : null));
    const mine = markets.map((m) => m?.traders.find((t) => t.trader === this.keeper.address));
    let bal = await this.walletBalances(sd);
    // inventory: keep inventoryTarget of each side by minting pairs from the tUSD float
    if (st.k < st.n && (await this.topUpInventory(s, sd, bal, mine))) bal = await this.walletBalances(sd);

    const bidBudget = bal.usd / 4n; // two markets per series, leave half the float idle
    for (const [i, side, mkt, mint, sq] of [
      [0, "Long", sd.longMarket, sd.longMint, q.long],
      [1, "Short", sd.shortMarket, sd.shortMint, q.short],
    ] as const) {
      const m = markets[i];
      if (!m || m.header.status !== phx.MarketStatus.Active) continue;
      const me = mine[i];
      const lockedBase = me ? (me.baseLotsLocked + me.baseLotsFree) * 10_000n : 0n; // base lot = 10_000 atoms
      const lockedQuote = me ? me.quoteLotsLocked + me.quoteLotsFree : 0n; // quote lot = 1 atom
      const tokens = (i === 0 ? bal.long : bal.short) + lockedBase;
      const asks = fitLevels(sq.asks, tokens / 10_000n, (l: Level) => l.lots);
      const bids = fitLevels(sq.bids, bidBudget + lockedQuote, bidCost);
      // nothing to place and nothing resting (a final series, an empty cone): no cancel-only tx
      if (!bids.length && !asks.length && !(me && (me.baseLotsLocked > 0n || me.quoteLotsLocked > 0n))) continue;
      const base = { market: mkt, trader: this.keeper.address, baseMint: mint, quoteMint: this.usdMint, baseVault: m.header.baseVault, quoteVault: m.header.quoteVault };
      const ixs = [kitIx(phx.cancelAllOrders(base))];
      const ttl = BigInt(now + this.env.quoteTtlSecs);
      if (bids.length || asks.length) {
        ixs.push(
          kitIx(
            phx.placeMultiplePostOnlyOrders({
              ...base,
              bids: bids.map((l) => ({ priceInTicks: l.priceInTicks, sizeInBaseLots: l.lots, lastValidUnixTimestampInSeconds: ttl })),
              asks: asks.map((l) => ({ priceInTicks: l.priceInTicks, sizeInBaseLots: l.lots, lastValidUnixTimestampInSeconds: ttl })),
              failedBehavior: phx.FailedMultipleLimitOrderBehavior.SkipOnInsufficientFundsAndAmendOnCross,
            }),
          ),
        );
      }
      const fmt = (ls: Level[]) => ls.map((l) => `${l.lots / 100n}@$${(Number(l.priceInTicks) / 100).toFixed(2)}`).join(" ") || "-";
      await sendTx(
        `quote ${side} ${s.address.slice(0, 6)} k=${st.k}/${st.n} fair $${(Number(sq.fair) / 1e6).toFixed(4)} cone [$${(Number(sq.low) / 1e6).toFixed(2)}, $${(Number(sq.high) / 1e6).toFixed(2)}] bids ${fmt(bids)} asks ${fmt(asks)}`,
        this.keeper,
        ixs,
        { cuLimit: 300_000 },
      );
    }
    this.lastQuote.set(s.address, { at: now, key });
  }

  /** The keeper's tUSD, Long and Short wallet balances of one series (one RPC call). */
  async walletBalances(sd: Series): Promise<{ usd: bigint; long: bigint; short: bigint }> {
    const [usd, long, short] = await tokenBalances([this.usdMint, sd.longMint, sd.shortMint].map((m) => ata(this.keeper.address, m)));
    return { usd: usd!, long: long!, short: short! };
  }

  /** Mints pairs when either side (wallet + resting on its book) is under half the target. True when it minted. */
  async topUpInventory(
    s: LiveSeries,
    sd: Series,
    bal: { usd: bigint; long: bigint; short: bigint },
    mine: ({ baseLotsLocked: bigint; baseLotsFree: bigint } | undefined)[],
  ): Promise<boolean> {
    const resting = (me: { baseLotsLocked: bigint; baseLotsFree: bigint } | undefined) => (me ? (me.baseLotsLocked + me.baseLotsFree) * 10_000n : 0n);
    const L = bal.long + resting(mine[0]);
    const S = bal.short + resting(mine[1]);
    const have = L < S ? L : S;
    if (have >= this.env.inventoryTarget / 2n) return false;
    let q = this.env.inventoryTarget - have;
    q -= q % 10_000n;
    if (q <= 0n) return false;
    const cost = math.mintCost(q, sd.cap);
    if (bal.usd < cost * 2n) {
      log("maker", `low tUSD float (${bal.usd}) for minting ${q} pairs at cap ${sd.cap}`);
      return false;
    }
    await sendTx(`mint_pair ${s.address.slice(0, 6)} q=${Number(q) / 1e6}`, this.keeper, [
      await g.getMintPairInstructionAsync({
        owner: this.keeper,
        series: address(s.address),
        longMint: address(sd.longMint),
        shortMint: address(sd.shortMint),
        ownerUsd: address(ata(this.keeper.address, this.usdMint)),
        ownerLong: address(ata(this.keeper.address, sd.longMint)),
        ownerShort: address(ata(this.keeper.address, sd.shortMint)),
        q,
      }),
    ]);
    return true;
  }

  // ------------------------------------------------------------------------------- crank

  async crankSeries(s: LiveSeries, now: number): Promise<string[]> {
    const gi = await this.gpu(s.gpu);
    if (!gi) return [];
    const st = syncedState(s.data, gi, now);
    const positions = await openPositions(s.address);
    if (!positions.length) return [];
    const picks = pickClaims(
      positions.map((p) => ({ address: p.address, side: p.data.side, q: p.data.q, paid: p.data.paid, payee: p.data.payee, closed: p.data.closed })),
      st,
      this.env.minClaim,
    );
    if (!picks.length) return [];
    const payeeAtas = picks.map((p) => ata(p.payee, this.usdMint));
    const exists = await getAccounts(payeeAtas);
    const ready = picks.map((p, i) => ({ ...p, payeeAta: payeeAtas[i]! })).filter((_, i) => !!exists[i]);
    if (ready.length < picks.length) log("crank", `${picks.length - ready.length} position(s) skipped: payee has no tUSD account`);
    const sigs: string[] = [];
    for (const batch of chunk(ready, this.env.claimBatch)) {
      const ix = await g.getClaimManyInstructionAsync({ gpuIndex: address(s.gpu), series: address(s.address) });
      const extra = batch.flatMap((p) => [
        { address: address(p.address), role: AccountRole.WRITABLE },
        { address: address(p.payeeAta), role: AccountRole.WRITABLE },
      ]);
      const full = { ...ix, accounts: [...ix.accounts, ...extra] } as Instruction;
      const total = batch.reduce((a, p) => a + p.claimable, 0n);
      sigs.push(await sendTx(`claim_many ${s.address.slice(0, 6)} k=${st.k} ${batch.length} position(s) $${(Number(total) / 1e6).toFixed(6)}`, this.keeper, [full], { cuLimit: 400_000 }));
    }
    return sigs;
  }

  // ------------------------------------------------------------------------------- intents

  async runIntents(now: number) {
    const intents = await allIntents();
    if (!intents.length) return;
    const seriesCache = new Map<string, Series | null>();
    const gpuCache = new Map<string, GpuIndex | null>();
    for (const it of intents) {
      const i = it.data;
      const until = this.intentBackoff.get(it.address) ?? 0;
      if (now < until) continue;
      if (!seriesCache.has(i.series)) seriesCache.set(i.series, await fetchSeries(i.series));
      const s = seriesCache.get(i.series);
      if (!s) continue;
      if (!gpuCache.has(s.gpuIndex)) gpuCache.set(s.gpuIndex, await fetchGpuAt(s.gpuIndex));
      const gi = gpuCache.get(s.gpuIndex);
      if (!gi) continue;
      const ownerUsd = ata(i.owner, this.usdMint);
      if (now >= Number(i.expiry)) {
        await sendTx(`expire_intent ${it.address.slice(0, 6)}`, this.keeper, [
          createAtaIdempotent({ payer: this.keeper.address, owner: i.owner, mint: this.usdMint }),
          await g.getExpireIntentInstructionAsync({ intent: address(it.address), rentPayer: address(i.rentPayer), ownerUsd: address(ownerUsd) }),
        ]);
        continue;
      }
      const nf = newestFix(gi);
      // Mirrors execute_intent: a fix after the intent, and a real post (a carried day repeats a known price).
      if (!nf || nf.day < i.createdDay || nf.status === math.FIX_STATUS_U8.CARRIED) continue;
      const hit = i.triggerKind === 0 ? nf.value >= i.triggerValue : nf.value <= i.triggerValue;
      if (!hit) continue;
      const market = i.side === 0 ? s.longMarket : s.shortMarket;
      const sideMint = i.side === 0 ? s.longMint : s.shortMint;
      if (market === DEFAULT_KEY) continue;
      const ma = await getAccount(market);
      if (!ma) continue;
      const h = phx.decodeMarketHeader(ma.data);
      const ix = await g.getExecuteIntentInstructionAsync({
        executor: this.keeper,
        gpuIndex: address(s.gpuIndex),
        series: address(i.series),
        intent: address(it.address),
        intentRentPayer: address(i.rentPayer),
        owner: address(i.owner),
        sideMint: address(sideMint),
        ownerTok: address(ata(i.owner, sideMint)),
        ownerUsd: address(ownerUsd),
        position: await positionPda(i.series, i.owner, i.positionNonce),
        phoenixProgram: address(phx.PHOENIX_PROGRAM_ID),
        market: address(market),
        baseVault: address(h.baseVault),
        quoteVault: address(h.quoteVault),
      });
      try {
        await sendTx(`execute_intent ${it.address.slice(0, 6)} (fix ${nf.day} $${(nf.value / 1e6).toFixed(2)})`, this.keeper, [
          createAtaIdempotent({ payer: this.keeper.address, owner: i.owner, mint: sideMint }),
          createAtaIdempotent({ payer: this.keeper.address, owner: i.owner, mint: this.usdMint }),
          ix,
        ], { cuLimit: 300_000 });
      } catch (e) {
        if (e instanceof TxError && e.info.custom === NOT_IMPLEMENTED) {
          log("intents", `${it.address} triggered but execute_intent is NotImplemented on this deploy; retry in 30 min`);
          this.intentBackoff.set(it.address, now + 1800);
        } else if (e instanceof TxError && e.info.custom != null && PERMANENT_INTENT_ERRORS.has(e.info.custom)) {
          // The month is final or the market is gone: this intent can never fill. Stop retrying;
          // its escrow comes back through expire_intent once it expires.
          log("intents", `${it.address} cannot fill any more (code ${e.info.custom}); waiting for expiry to refund`);
          this.intentBackoff.set(it.address, Math.max(now + 3600, Number(i.expiry) + 1));
        } else {
          log("intents", `${it.address}: ${(e as Error).message}`);
          this.intentBackoff.set(it.address, now + 300);
        }
      }
    }
  }

  // ------------------------------------------------------------------------------- demo roll

  /** A finished demo month: tombstone both markets (orders cancelled, seats evicted, rent back),
   *  settle the keeper's leftover tokens, final claims via the crank. Done-ness is read from chain
   *  (markets gone or tombstoned, nothing left to settle), so a missing book record cannot make it
   *  re-run every tick; a failed tombstone (another trader's resting orders) retries hourly and
   *  never blocks the settle. */
  async rollIfFinal(s: LiveSeries, now: number) {
    if (this.rolled.has(s.address) || now < (this.rollRetryAt.get(s.address) ?? 0)) return;
    const gi = await this.gpu(s.gpu);
    if (!gi) return;
    const st = syncedState(s.data, gi, now);
    if (st.k < st.n) return;
    const month = s.data.month;
    const mkts = [s.data.longMarket, s.data.shortMarket].filter((m) => m !== DEFAULT_KEY);
    const mintAtas = [s.data.longMint, s.data.shortMint].map((m) => ata(this.keeper.address, m));
    const isDone = async () => {
      const [statuses, bals] = await Promise.all([Promise.all(mkts.map(marketStatus)), tokenBalances(mintAtas)]);
      return statuses.every((x) => x === null || x === phx.MarketStatus.Tombstoned) && bals.every((b) => b < 100n);
    };
    if (await isDone()) {
      this.rolled.add(s.address);
      this.recordRoll(s, {}, true);
      return;
    }
    if (s.data.k < s.data.n) {
      await sendTx(`sync final ${s.address.slice(0, 6)}`, this.keeper, [g.getSyncInstruction({ gpuIndex: address(s.gpu), series: address(s.address), maxDays: 255 })]);
    }
    await this.crankSeries(s, now);
    const sigs: Record<string, string> = {};
    let tombstoneFailed = false;
    for (const mkt of mkts) {
      try {
        const r = await tombstoneMarket({ authority: this.admin!, market: mkt, makers: [this.keeper], label: `roll ${monthLabel(month)} ${mkt.slice(0, 6)}` });
        Object.assign(sigs, prefix(`${mkt.slice(0, 6)}_`, r.sigs));
      } catch (e) {
        tombstoneFailed = true;
        log("roll", `${monthLabel(month)} tombstone ${mkt.slice(0, 6)}: ${(e as Error).message.slice(0, 300)}; settling anyway, retry in 1 h`);
      }
    }
    const bals = await tokenBalances(mintAtas);
    for (const [side, mint] of [[0, s.data.longMint], [1, s.data.shortMint]] as const) {
      const bal = bals[side]!;
      const q = bal - (bal % 100n);
      if (q <= 0n) continue;
      sigs[`settle_${side}`] = await sendTx(`settle ${side === 0 ? "Long" : "Short"} ${monthLabel(month)} q=${Number(q) / 1e6}`, this.keeper, [
        await g.getSettleInstructionAsync({
          owner: this.keeper,
          series: address(s.address),
          sideMint: address(mint),
          ownerTok: address(mintAtas[side]!),
          ownerUsd: address(ata(this.keeper.address, this.usdMint)),
          side,
          q,
        }),
      ]);
    }
    const done = !tombstoneFailed && (await isDone());
    if (done) this.rolled.add(s.address);
    else this.rollRetryAt.set(s.address, now + 3600);
    this.recordRoll(s, sigs, done);
    log("roll", `${monthLabel(month)} ${done ? "rolled" : "partly rolled"}`, sigs);
  }

  /** Records a roll in the book (creating the month's record when this host never listed it). */
  recordRoll(s: LiveSeries, sigs: Record<string, string>, done: boolean) {
    const month = String(s.data.month);
    const known = loadBook().demo.months[month];
    if (known?.settled && known?.tombstoned && !Object.keys(sigs).length) return;
    if (!done && !Object.keys(sigs).length) return;
    updateBook((b) => {
      const m = (b.demo.months[month] ??= {
        month: s.data.month,
        label: monthLabel(s.data.month),
        series: s.address,
        longMint: s.data.longMint,
        shortMint: s.data.shortMint,
        sigs: {},
      });
      if (done) m.settled = m.tombstoned = true;
      m.sigs = { ...m.sigs, ...sigs };
    });
  }
}

function prefix(p: string, o: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [p + k, v]));
}

