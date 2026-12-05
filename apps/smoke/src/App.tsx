// embr sign check: connect (Phantom / Solflare / Privy email), balances, faucet, lock 1 GPU-hour
// on the demo month (Phoenix buy + stream_out in one transaction, preview first), collect.
import {
  EmbrTxError,
  collect,
  explorerAddress,
  explorerTx,
  loadTradeContext,
  lockCost,
  lockCostPreview,
  requestFaucet,
  shortAddress as short,
  sol,
  U,
  usd,
  type LoadedTradeContext,
  type PositionItem,
  type SeriesItem,
  type TradePreview,
} from "@embr/client";
import { usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import type { TransactionSigner } from "@solana/kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, liveDemoSeries, loadBalances, loadEnv, openPositions, type Balances, type Env } from "./chain";
import { bytesSigner, CHAIN, connectStandard, deepLink, DEV_SIGNER, devKeypairSigner, findStandardWallet, isMobile, onWalletsChanged, type ExtName } from "./signers";

type Kind = ExtName | "Privy email" | "Test keypair";
interface Conn {
  kind: Kind;
  address: string;
  signer: TransactionSigner;
  disconnect: () => Promise<void>;
}
interface LogLine {
  t: string;
  text: string;
  tone: "ok" | "err" | "info";
  sig?: string;
}

const Q_ONE = U; // 1 token = 1 GPU-hour of the month
/** How long to wait for Privy's own createOnLogin before creating the Solana wallet here. */
const PRIVY_CREATE_GRACE_MS = 4_000;

function errText(e: unknown): string {
  if (e instanceof EmbrTxError) {
    const tail = e.logs?.filter((l) => /Error|error|failed/.test(l)).slice(-2).join(" | ");
    return `${e.code}: ${e.message}${e.detail ? ` (${e.detail})` : ""}${tail ? ` [${tail}]` : ""}`;
  }
  return e instanceof Error ? e.message : String(e);
}

export function App() {
  const [env, setEnv] = useState<Env | null>(null);
  const [envErr, setEnvErr] = useState<string | null>(null);
  const [conn, setConn] = useState<Conn | null>(null);
  const [bal, setBal] = useState<Balances | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  // One snapshot: the series, its loaded accounts and the numbers shown. Set only when all three
  // come from the same read, so Lock never mixes a new series with an old preview.
  const [preview, setPreview] = useState<{ series: SeriesItem; p: TradePreview; ctx: LoadedTradeContext } | null>(null);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [sigs, setSigs] = useState<{ faucet?: string; lock?: string; collect?: string }>({});
  const [, force] = useState(0);

  const log = useCallback((text: string, tone: LogLine["tone"] = "info", sig?: string) => {
    const t = new Date().toLocaleTimeString("en-GB", { hour12: false });
    setLogs((l) => [{ t, text, tone, sig }, ...l].slice(0, 60));
  }, []);

  useEffect(() => {
    loadEnv().then(setEnv, (e) => setEnvErr(errText(e)));
    return onWalletsChanged(() => force((n) => n + 1));
  }, []);

  // ---------------------------------------------------------------- Privy (email + embedded wallet)
  const { ready: privyReady, authenticated, login, logout } = usePrivy();
  const { wallets: privyWallets, ready: privyWalletsReady } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { createWallet } = useCreateWallet();
  const signRef = useRef(signTransaction);
  signRef.current = signTransaction;
  // Each Email press bumps the attempt (0 = not connecting). The attempt is an effect dependency,
  // so pressing Email again re-runs the effect even when nothing else changed (e.g. after a
  // failed createWallet), and each attempt creates a wallet at most once (no retry loop).
  const [privyAttempt, setPrivyAttempt] = useState(0);
  const createdFor = useRef(0);

  useEffect(() => {
    if (!privyAttempt || !authenticated || !privyWalletsReady) return;
    const w = privyWallets.find((x) => x.standardWallet.name === "Privy");
    if (w) {
      setPrivyAttempt(0);
      createdFor.current = 0;
      const signer = bytesSigner(w.address, async (wire) => (await signRef.current({ transaction: wire, wallet: w, chain: CHAIN })).signedTransaction);
      setConn({ kind: "Privy email", address: w.address, signer, disconnect: async () => void (await logout()) });
      log(`connected Privy embedded wallet ${short(w.address)}`, "ok");
      return;
    }
    if (createdFor.current === privyAttempt) return;
    // Privy's createOnLogin (main.tsx) usually makes the wallet right after a first login. Give it
    // a moment before creating one here; the timer is cancelled as soon as the wallet list changes,
    // so the two never race to create.
    const attempt = privyAttempt;
    const id = setTimeout(() => {
      createdFor.current = attempt;
      log("no Privy Solana wallet yet, creating one");
      createWallet().catch((e) => log(`Privy createWallet: ${errText(e)} (press Email to retry)`, "err"));
    }, PRIVY_CREATE_GRACE_MS);
    return () => clearTimeout(id);
  }, [privyAttempt, authenticated, privyWalletsReady, privyWallets, createWallet, logout, log]);

  const connectPrivy = () => {
    setPrivyAttempt((n) => n + 1);
    if (authenticated) return;
    log("opening Privy email login");
    try {
      login();
    } catch (e) {
      log(`Privy login: ${errText(e)}`, "err");
    }
  };

  // ---------------------------------------------------------------- Phantom / Solflare
  const connectExt = async (name: ExtName) => {
    const w = findStandardWallet(name);
    if (!w) {
      // Phone: reopen this page inside the wallet's own browser. Desktop: nothing to open.
      if (isMobile()) window.location.href = deepLink(name);
      else log(`${name} is not installed in this browser. Install the extension, or open this page on your phone.`, "err");
      return;
    }
    setBusy(`connect-${name}`);
    try {
      const c = await connectStandard(w);
      setConn({ kind: name, address: c.account.address, signer: c.signer, disconnect: c.disconnect });
      log(`connected ${name} ${short(c.account.address)}`, "ok");
    } catch (e) {
      log(`${name} connect: ${errText(e)}`, "err");
    } finally {
      setBusy(null);
    }
  };

  const connectDev = async () => {
    const d = await devKeypairSigner();
    setConn({ kind: "Test keypair", address: d.address, signer: d.signer, disconnect: async () => undefined });
    log(`connected dev test keypair ${short(d.address)}`, "ok");
  };

  const disconnect = async () => {
    await conn?.disconnect().catch(() => undefined);
    setConn(null);
    setBal(null);
    setPreview(null);
    setPositions([]);
    setSigs({});
  };

  // ---------------------------------------------------------------- reads
  const refresh = useCallback(async () => {
    if (!env || !conn) return;
    try {
      const [b, ps] = await Promise.all([loadBalances(env, conn.address), openPositions(conn.address).catch(() => [] as PositionItem[])]);
      setBal(b);
      setPositions(ps);
    } catch (e) {
      log(`balances: ${errText(e)}`, "err");
    }
  }, [env, conn, log]);

  useEffect(() => {
    void refresh();
    if (!conn) return;
    const id = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(id);
  }, [refresh, conn]);

  // ---------------------------------------------------------------- actions
  const ctxOf = () => ({ rpc: env!.rpc, signer: conn!.signer, send: { onStatus: (s: string) => log(`tx: ${s}`) } });

  const doFaucet = async () => {
    if (!conn) return;
    setBusy("faucet");
    try {
      const r = await requestFaucet({ wallet: conn.address, api });
      if ("signature" in r) {
        setSigs((s) => ({ ...s, faucet: r.signature }));
        log(`faucet: +${usd(r.tusd, { decimals: 0 })} tUSD, +${sol(r.sol)}`, "ok", r.signature);
      } else {
        const when = r.retryAt ? ` (next drip ${new Date(r.retryAt * 1000).toLocaleString()})` : "";
        log(`faucet: ${r.error}${when}`, "err");
      }
      await refresh();
    } catch (e) {
      log(`faucet: ${errText(e)}`, "err");
    } finally {
      setBusy(null);
    }
  };

  const doPreview = async () => {
    if (!env || !conn) return;
    setBusy("preview");
    try {
      const s = await liveDemoSeries(env);
      const ctx = await loadTradeContext(env.rpc, s.address, { owner: conn.address, usdMint: env.cfg.usdMint });
      const p = lockCostPreview(ctx, Q_ONE);
      setPreview({ series: s, p, ctx });
      log(`preview ${s.label}: cost ${usd(p.cost)}${p.ok ? "" : ` (not ok: ${p.error})`}`, p.ok ? "info" : "err");
    } catch (e) {
      log(`preview: ${errText(e)}`, "err");
    } finally {
      setBusy(null);
    }
  };

  const doLock = async () => {
    if (!env || !conn || !preview) return;
    const { series, p, ctx } = preview;
    setBusy("lock");
    try {
      // Bind the fill to the previewed book: no token fills above the previewed worst level. If the
      // maker requoted higher since the preview, the IOC buy fails instead of paying more (refresh
      // the preview and try again).
      const r = await lockCost(ctxOf(), { series: series.address, q: Q_ONE, maxPrice: p.worstPrice, seriesAccount: ctx.seriesAccount });
      setSigs((s) => ({ ...s, lock: r.signature }));
      log(`locked 1 GPU-hour (${series.label}), position ${r.created ? short(r.created) : "?"}`, "ok", r.signature);
      setPreview(null);
      await refresh();
    } catch (e) {
      log(`lock: ${errText(e)}`, "err");
    } finally {
      setBusy(null);
    }
  };

  const doCollect = async () => {
    if (!env || !conn) return;
    setBusy("collect");
    try {
      const ps = await openPositions(conn.address);
      setPositions(ps);
      if (ps.length === 0) throw new Error("no open position yet: lock first");
      const r = await collect(ctxOf(), { positions: ps.map((p) => p.address) });
      setSigs((s) => ({ ...s, collect: r.signature }));
      const claimable = ps.reduce((a, p) => a + BigInt(p.claimable), 0n);
      log(`collected from ${ps.length} position(s), about ${usd(claimable)} was waiting`, "ok", r.signature);
      await refresh();
    } catch (e) {
      log(`collect: ${errText(e)}`, "err");
    } finally {
      setBusy(null);
    }
  };

  // ---------------------------------------------------------------- render
  const cfg = env?.cfg;
  const mobile = isMobile();
  const ext = (name: ExtName) => {
    const found = !!findStandardWallet(name);
    return (
      <button key={name} className="btn" disabled={!!busy} onClick={() => void connectExt(name)}>
        {name}
        <span className="sub">{found ? "detected" : mobile ? "opens the app" : "not installed"}</span>
      </button>
    );
  };
  const sigLink = (sig?: string) =>
    sig && cfg ? (
      <a className="sig" href={explorerTx(sig, cfg.explorer)} target="_blank" rel="noreferrer">
        {short(sig)} on explorer
      </a>
    ) : null;
  const claimable = positions.reduce((a, p) => a + BigInt(p.claimable), 0n);
  const p = preview?.p;

  return (
    <main>
      <header>
        <h1>embr sign check</h1>
        <p className="lede">
          Devnet only. Proves each login can sign a real embr transaction: get test dollars, lock 1 GPU-hour on the demo month, collect.
        </p>
        {envErr && <p className="err">API: {envErr}</p>}
      </header>

      <section>
        <h2>
          <span className="n">1</span> Connect
        </h2>
        {conn ? (
          <div className="card">
            <div className="row">
              <span className="pill">{conn.kind}</span>
              {cfg ? (
                <a href={explorerAddress(conn.address, cfg.explorer)} target="_blank" rel="noreferrer" className="mono">
                  {short(conn.address)}
                </a>
              ) : (
                <span className="mono">{short(conn.address)}</span>
              )}
              <button className="link" onClick={() => void navigator.clipboard?.writeText(conn.address)}>
                copy
              </button>
              <button className="link" onClick={() => void disconnect()}>
                disconnect
              </button>
            </div>
            <div className="bal">
              <div>
                <span className="k">SOL</span>
                <span className="v">{bal ? sol(bal.sol) : "..."}</span>
              </div>
              <div>
                <span className="k">tUSD</span>
                <span className="v">{bal ? usd(bal.usd) : "..."}</span>
              </div>
              <button className="link" onClick={() => void refresh()}>
                refresh
              </button>
            </div>
          </div>
        ) : (
          <div className="grid">
            {ext("Phantom")}
            {ext("Solflare")}
            <button className="btn" disabled={!privyReady || !!busy} onClick={connectPrivy}>
              Email
              <span className="sub">{privyReady ? (authenticated ? "signed in" : "Privy") : "loading"}</span>
            </button>
            {DEV_SIGNER && (
              <button className="btn dev" onClick={() => void connectDev()}>
                Test keypair
                <span className="sub">dev only</span>
              </button>
            )}
          </div>
        )}
        {!conn && mobile && (
          <p className="hint">
            On a phone, Phantom and Solflare open this page inside their own browser. Set the wallet to devnet (Phantom: Settings, Developer settings, Testnet mode) so the
            balances in the wallet match.
          </p>
        )}
      </section>

      <section className={conn ? "" : "off"}>
        <h2>
          <span className="n">2</span> Get test dollars
        </h2>
        <p className="hint">The embr faucet sends 10,000 tUSD and a little devnet SOL for fees. Once a day per wallet.</p>
        <button className="btn wide" disabled={!conn || !!busy} onClick={() => void doFaucet()}>
          {busy === "faucet" ? "Asking the faucet..." : "Get test dollars"}
        </button>
        {sigLink(sigs.faucet)}
      </section>

      <section className={conn ? "" : "off"}>
        <h2>
          <span className="n">3</span> Lock 1 GPU-hour on the demo month
        </h2>
        <p className="hint">
          Buys 1 Long on Phoenix and opens a daily-pay position in ONE transaction. The demo month runs a day every 10 minutes.
        </p>
        <button className="btn wide ghost" disabled={!conn || !!busy || !env} onClick={() => void doPreview()}>
          {busy === "preview" ? "Reading the book..." : preview ? "Refresh preview" : "Show the preview"}
        </button>
        {preview && p && (
          <div className="card preview">
            <div className="ttl">{preview.series.label}</div>
            <dl>
              <dt>You pay now</dt>
              <dd>{usd(p.cost)}</dd>
              <dt>Price per GPU-hour</dt>
              <dd>{usd(p.avgPrice)}</dd>
              <dt>Paid back to you daily, about</dt>
              <dd>{usd(p.dailyPayEstimate, { decimals: 4 })} / day</dd>
              <dt>Month result, worst to best</dt>
              <dd>
                {usd(p.worstCase)} to {usd(p.bestCase)}
              </dd>
              <dt>Refundable rent</dt>
              <dd>{sol(p.rentLamports)}</dd>
            </dl>
            {!p.ok && <p className="err">Not ready: {p.error}</p>}
            <button className="btn wide" disabled={!!busy || !p.ok} onClick={() => void doLock()}>
              {busy === "lock" ? "Signing and sending..." : `Lock 1 GPU-hour for ${usd(p.cost)}`}
            </button>
          </div>
        )}
        {sigLink(sigs.lock)}
      </section>

      <section className={conn ? "" : "off"}>
        <h2>
          <span className="n">4</span> Collect
        </h2>
        <p className="hint">
          Claims what your positions have earned so far. The keeper also pays daily on its own, so this is often a few cents or zero; the transaction still proves the
          signature.
        </p>
        <div className="row">
          <span>
            {positions.length} open position{positions.length === 1 ? "" : "s"}, {usd(claimable)} waiting
          </span>
        </div>
        <button className="btn wide" disabled={!conn || !!busy || positions.length === 0} onClick={() => void doCollect()}>
          {busy === "collect" ? "Signing and sending..." : "Collect"}
        </button>
        {sigLink(sigs.collect)}
      </section>

      <section>
        <h2>Log</h2>
        <ol className="log">
          {logs.length === 0 && <li className="info">nothing yet</li>}
          {logs.map((l, i) => (
            <li key={i} className={l.tone}>
              <span className="t">{l.t}</span> {l.text} {sigLink(l.sig)}
            </li>
          ))}
        </ol>
      </section>
      <footer>embr devnet, program {cfg ? short(cfg.programId) : "..."}</footer>
    </main>
  );
}
