/*
  The real wallet layer, loaded ONLY in a live build (see mode.ts and WalletRoot.tsx).

  It renders nothing of its own: it mounts Privy (for the email login and its embedded Solana
  wallet) and a bridge that connects Phantom / Solflare through wallet-standard, then publishes
  the address, status and signer to store.ts. Same flows as apps/smoke/src/App.tsx, which passed
  on his iPhone Dec 6.
*/
// first, before anything from Privy is evaluated (see the file)
import "./polyfill";
import { PrivyProvider, useLogin, usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useSignMessage, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions, type TransactionSigner } from "@solana/kit";
import { describeWalletError } from "@embr/client";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { PRIVY_APP_ID } from "./mode";
import { bytesSigner, CHAIN, connectStandard, deepLink, type ExtName, findStandardWallet, isMobile, onWalletsChanged } from "./signers";
import { CLOSED } from "../lib/act";
import { publishLive, type Way, type WayKey } from "./store";

const DEVNET_HTTP = "https://api.devnet.solana.com";
const DEVNET_WS = "wss://api.devnet.solana.com";
/** How long to let Privy's own createOnLogin make the Solana wallet before making one here. */
const PRIVY_CREATE_GRACE_MS = 4_000;
const SAVED = "embr.wallet.way";

function saveWay(w: WayKey | null): void {
  try {
    if (w) localStorage.setItem(SAVED, w);
    else localStorage.removeItem(SAVED);
  } catch {
    /* private window: the login just does not survive a reload */
  }
}
function savedWay(): WayKey | null {
  try {
    const v = localStorage.getItem(SAVED);
    return v === "Phantom" || v === "Solflare" || v === "Email" ? v : null;
  } catch {
    return null;
  }
}

interface Conn {
  kind: WayKey;
  address: string;
  signer: TransactionSigner;
  /** Sign plain bytes (pairing an agent). */
  signMessage: (message: Uint8Array) => Promise<Uint8Array>;
  disconnect: () => Promise<void>;
  stop?: () => void;
}

function Bridge() {
  const [conn, setConnRaw] = useState<Conn | null>(null);
  const [busy, setBusy] = useState<WayKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  // bumped when a wallet extension registers: the list of ways is rebuilt then
  const [seen, bump] = useState(0);
  const connRef = useRef<Conn | null>(null);
  /** A logout still on its way to Privy. */
  const leaving = useRef<Promise<void> | null>(null);

  const setConn = useCallback((c: Conn | null) => {
    connRef.current?.stop?.();
    connRef.current = c;
    setConnRaw(c);
    saveWay(c?.kind ?? null);
  }, []);

  useEffect(() => onWalletsChanged(() => bump((n) => n + 1)), []);

  /* ---- Privy email + embedded wallet ---- */
  const { ready: privyReady, authenticated, logout, user } = usePrivy();
  // a Privy login is named by how the person came in
  const viaGoogle = Boolean(user?.google);
  // The email window closed without a login: stop showing "connecting" (Privy says so here).
  const { login } = useLogin({
    onError: (code) => {
      setBusy(null);
      setPrivyAttempt(0);
      if (!connRef.current) saveWay(null);
      if (String(code) !== "exited_auth_flow") setError(`The login did not finish (${String(code)}). Try again.`);
    },
  });
  const { wallets: privyWallets, ready: privyWalletsReady } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { signMessage } = useSignMessage();
  const signMsgRef = useRef(signMessage);
  signMsgRef.current = signMessage;
  const { createWallet } = useCreateWallet();
  const signRef = useRef(signTransaction);
  signRef.current = signTransaction;
  // Each Email press bumps the attempt (0 = not connecting), so pressing again re-runs the effect,
  // and each attempt creates a wallet at most once.
  const [privyAttempt, setPrivyAttempt] = useState(0);
  const createdFor = useRef(0);

  // A reload with a Privy login still open: pick it straight back up. This is also how a Google
  // login ever finishes: Google's chooser opens in the SAME tab on many browsers (qutebrowser, most
  // phones), so the page reloads on the way back and the attempt held in memory is gone. Found in
  // the Dec 7 devnet test: Privy said "authenticated" and the app still showed "Log in". So any
  // open Privy login is attached, unless the wallet used last was Phantom or Solflare.
  useEffect(() => {
    const way = savedWay();
    if (privyReady && authenticated && way !== "Phantom" && way !== "Solflare" && !connRef.current) setPrivyAttempt((n) => n || 1);
  }, [privyReady, authenticated]);

  // Privy says the session is over (logged out elsewhere, or it ran out): its wallet cannot sign any more.
  useEffect(() => {
    if (privyReady && !authenticated && connRef.current?.kind === "Email") setConn(null);
  }, [privyReady, authenticated, setConn]);

  useEffect(() => {
    if (!privyAttempt || !authenticated || !privyWalletsReady) return;
    const w = privyWallets.find((x) => x.standardWallet.name === "Privy");
    if (w) {
      setPrivyAttempt(0);
      createdFor.current = 0;
      setBusy(null);
      // a slow createOnLogin can make our own createWallet fail first; the wallet is here now, so that error is stale
      setError(null);
      const signer = bytesSigner(w.address, async (wire) => 
        // No Privy screens: embr's own "Before you sign" sheet and the hold ARE the confirmation.
        // With them on, Privy shows "Confirm" and then "Transaction signed! Close", and holds the
        // signature until Close is pressed; by then the blockhash is stale and the transaction is
        // dropped (found in the Dec 7 devnet test: three prompts in a row, nothing on chain).
        (await signRef.current({ transaction: wire, wallet: w, chain: CHAIN, options: { uiOptions: { showWalletUIs: false } } })).signedTransaction);
      // quiet, like signing a transaction: embr's own sheet is the confirmation
      const signMessage = async (message: Uint8Array) => (await signMsgRef.current({ message, wallet: w, options: { uiOptions: { showWalletUIs: false } } })).signature;
      setConn({ kind: "Email", address: w.address, signer, signMessage, disconnect: async () => void (await logout()) });
      return;
    }
    if (createdFor.current === privyAttempt) return;
    const attempt = privyAttempt;
    const id = setTimeout(() => {
      createdFor.current = attempt;
      createWallet().catch((e: unknown) => {
        setBusy(null);
        setError(`Could not make your wallet: ${describeWalletError(e)}. Try again.`);
      });
    }, PRIVY_CREATE_GRACE_MS);
    return () => clearTimeout(id);
  }, [privyAttempt, authenticated, privyWalletsReady, privyWallets, createWallet, logout, setConn]);

  /* ---- Phantom / Solflare ---- */
  const attachStandard = useCallback(
    async (name: ExtName, silent: boolean) => {
      const w = findStandardWallet(name);
      if (!w) return false;
      const c = await connectStandard(w, silent);
      const stop = c.onChange((accounts) => {
        const next = accounts[0];
        if (!next) setConn(null);
        else if (next.address !== c.account.address) void attachStandard(name, true).catch(() => setConn(null));
      });
      setConn({ kind: name, address: c.account.address, signer: c.signer, signMessage: c.signMessage, disconnect: c.disconnect, stop });
      return true;
    },
    [setConn],
  );

  // A reload: reconnect quietly to the wallet used last time, if it still trusts this site.
  const triedSilent = useRef(false);
  useEffect(() => {
    if (triedSilent.current || connRef.current) return;
    const way = savedWay();
    if (way !== "Phantom" && way !== "Solflare") return;
    if (!findStandardWallet(way)) return; // the extension may still be injecting: a later bump retries
    triedSilent.current = true;
    attachStandard(way, true).catch(() => saveWay(null));
  });

  const connect = useCallback(
    async (way: WayKey) => {
      setError(null);
      if (way === "Email") {
        setBusy("Email");
        // pressed right after Log out: wait for that logout, or the session being torn down is attached again
        const wasLeaving = leaving.current;
        if (wasLeaving) await wasLeaving;
        setPrivyAttempt((n) => n + 1);
        if (authenticated && !wasLeaving) return;
        try {
          // remembered before the login leaves the page (a redirect loses everything in memory)
          saveWay("Email");
          login();
        } catch (e) {
          setBusy(null);
          setError(describeWalletError(e));
        }
        return;
      }
      if (!findStandardWallet(way)) {
        if (isMobile()) window.location.href = deepLink(way);
        else setError(`${way} is not installed in this browser.`);
        return;
      }
      setBusy(way);
      try {
        await attachStandard(way, false);
      } catch (e) {
        const text = describeWalletError(e);
        setError(CLOSED.test(text) ? `You closed ${way} before connecting.` : text);
      } finally {
        setBusy(null);
      }
    },
    [authenticated, login, attachStandard],
  );

  const disconnect = useCallback(async () => {
    const c = connRef.current;
    setConn(null);
    setError(null);
    const gone = (c?.disconnect() ?? Promise.resolve()).catch(() => undefined).finally(() => {
      if (leaving.current === gone) leaving.current = null;
    });
    leaving.current = gone;
    await gone;
  }, [setConn]);
  const clearError = useCallback(() => setError(null), []);

  // Publish to the store when something it shows has changed.
  const ways = useMemo<Way[]>(() => {
    const mobile = isMobile();
    const list: Way[] = (["Phantom", "Solflare"] as ExtName[]).map((name) => {
      const found = Boolean(findStandardWallet(name));
      return { key: name, label: name, note: found ? "Detected" : mobile ? "Opens the app" : "Not installed", ready: found || mobile };
    });
    list.push({ key: "Email", label: "Google or email", note: privyReady ? "No wallet needed" : "Starting…", ready: privyReady });
    return list;
    // `seen` is the reason to look again: an extension registered itself after the page loaded
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  }, [seen, privyReady]);

  useEffect(() => {
    publishLive(
      {
        status: conn ? "in" : busy ? "connecting" : "out",
        address: conn?.address ?? null,
        kind: conn?.kind ?? null,
        how: conn ? (conn.kind === "Email" ? (viaGoogle ? "Google" : "Email") : conn.kind) : null,
        signer: conn?.signer ?? null,
        signMessage: conn?.signMessage ?? null,
        error,
        ways,
      },
      { connect, disconnect, clearError },
    );
  }, [conn, busy, error, ways, viaGoogle, connect, disconnect, clearError]);

  return null;
}

export default function LiveWallet() {
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        // Google and email only (Google turned on in the Privy dashboard, Dec 7): Phantom and Solflare
        // connect directly through wallet-standard, so Privy never sits between the page and an
        // extension wallet (same as apps/smoke).
        loginMethods: ["google", "email"],
        appearance: { walletChainType: "solana-only", landingHeader: "Log in to embr" },
        embeddedWallets: {
          solana: { createOnLogin: "users-without-wallets" },
          ethereum: { createOnLogin: "off" },
          // the same choice for every embedded-wallet action: embr's sheets confirm, Privy stays quiet
          showWalletUIs: false,
        },
        solana: {
          rpcs: {
            "solana:devnet": { rpc: createSolanaRpc(DEVNET_HTTP), rpcSubscriptions: createSolanaRpcSubscriptions(DEVNET_WS) },
          },
        },
      }}
    >
      <Bridge />
    </PrivyProvider>
  );
}
