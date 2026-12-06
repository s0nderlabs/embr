/*
  The connect sheet: the ways in when logged out; the address, balance, test dollars and
  Log out when logged in. The logic was built by the gap-audit agent (Dec 7); the look and motion
  by the UI session. Its styles live only in wallet.css.
*/
import { useState } from "react";
import { type ConfigResponse, explorerAddress, explorerTx, type HoldingsResponse, shortAddress, sol, usd } from "@embr/client";
import { Coin } from "../brand/Coin";
import { Picker } from "../chip/Picker";
import { getTestDollars } from "../lib/act";
import { api, useQuery } from "../lib/data";
import { NavIcon } from "../shell/NavIcon";
import { Roll } from "../chip/Roll";
import { cue } from "../fx/sound";
import { type WayKey, useWallet } from "./store";
import "./wallet.css";

// Kept here (not imported from signers.ts) so the lab never loads the wallet adapters.
const isMobile = (): boolean => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export function ConnectSheet() {
  const w = useWallet();
  const config = useQuery<ConfigResponse>("config", () => api.config());
  const holdings = useQuery<HoldingsResponse>(w.address ? `holdings:${w.address}` : null, () => api.holdings(w.address!));
  const [drip, setDrip] = useState<{ busy: boolean; text: string | null; sig: string | null }>({ busy: false, text: null, sig: null });
  const [copied, setCopied] = useState(false);
  const [picked, setPicked] = useState<WayKey | null>(null);
  const devnet = (config.data?.cluster ?? "devnet") === "devnet";
  const explorer = config.data?.explorer;

  const close = () => {
    w.closeSheet();
    w.clearError();
    setDrip({ busy: false, text: null, sig: null });
  };

  const faucet = async () => {
    if (!w.address || drip.busy) return;
    setDrip({ busy: true, text: null, sig: null });
    const r = await getTestDollars(w.address);
    setDrip(r.ok ? { busy: false, text: `${usd(r.tusd, { decimals: 0 })} test dollars are on their way.`, sig: r.signature } : { busy: false, text: r.message, sig: null });
    // money arriving gets the same small pop a signed lock does
    if (r.ok) cue("done");
  };

  const copy = async () => {
    if (!w.address) return;
    try {
      await navigator.clipboard.writeText(w.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* no clipboard here: the address is on screen to copy by hand */
    }
  };

  const loggedIn = w.status === "in" && w.address;
  const h = holdings.data;
  const empty = h ? BigInt(h.tusd) === 0n : false;

  // which way was pressed, so only its row shows the wait
  const waiting = w.status === "connecting" || w.status === "loading";

  return (
    <Picker open={w.sheetOpen} onClose={close} mode="sheet" label={loggedIn ? "Your wallet" : "Log in"} width={400}>
      <div className="wl" data-status={w.status} data-mode={w.mode}>
        {loggedIn ? (
          <>
            <div className="wl-who">
              <WayMark way={w.kind} />
              <p>
                <b>{w.kind === "Lab" ? "Lab wallet" : w.kind}</b>
                {explorer && w.mode === "live" ? (
                  <a className="tnum" data-cur="Open" href={explorerAddress(w.address!, explorer)} target="_blank" rel="noreferrer">
                    {shortAddress(w.address!)}
                  </a>
                ) : (
                  <span className="tnum">{shortAddress(w.address!)}</span>
                )}
              </p>
              <button type="button" className="wl-copy" data-done={copied || undefined} onClick={() => void copy()}>
                {copied ? "Copied" : "Copy"}
              </button>
            </div>

            <div className="wl-money">
              <p className="wl-label">Test dollars</p>
              <p className="wl-num tnum">{h ? <Roll text={usd(h.tusd)} /> : "…"}</p>
              <p className="wl-fees">
                <span className="tnum">{h ? sol(h.solLamports) : "…"}</span> for fees
              </p>
            </div>

            {devnet ? (
              <>
                <button type="button" className="pill" data-kind={empty ? "prime" : "soft"} data-busy={drip.busy || undefined} disabled={drip.busy} onClick={() => void faucet()}>
                  {drip.busy ? <i className="wl-spin" aria-hidden="true" /> : null}
                  {drip.busy ? "Asking" : "Get test dollars"}
                </button>
                {drip.text ? (
                  <p className="wl-note" data-tone={drip.sig ? "ok" : "err"} role="status">
                    {drip.text}{" "}
                    {drip.sig && explorer && w.mode === "live" ? (
                      <a href={explorerTx(drip.sig, explorer)} target="_blank" rel="noreferrer">
                        See it
                      </a>
                    ) : null}
                  </p>
                ) : (
                  <p className="wl-note">Once a day. Comes with a little SOL for fees.</p>
                )}
              </>
            ) : null}

            <button
              type="button"
              className="wl-out"
              onClick={() => {
                void w.disconnect();
                close();
              }}
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <header className="wl-head">
              <h3>Log in</h3>
              <p>embr runs on Solana devnet, with test dollars.</p>
            </header>
            <ul className="wl-ways">
              {w.ways.map((way) => (
                <li key={way.key}>
                  <button
                    type="button"
                    className="wl-way"
                    data-way={way.key}
                    data-ready={way.ready || undefined}
                    data-picked={(waiting && picked === way.key) || undefined}
                    disabled={waiting}
                    aria-busy={(waiting && picked === way.key) || undefined}
                    onClick={() => {
                      setPicked(way.key);
                      void w.connect(way.key).then(() => {
                        // the lab logs in at once: the sheet's job is done
                        if (w.mode === "mock") close();
                      });
                    }}
                  >
                    <WayMark way={way.key} />
                    <b>{way.label}</b>
                    <span data-on={way.note === "Detected" || undefined}>{way.note}</span>
                    {waiting && picked === way.key ? <i className="wl-spin" aria-hidden="true" /> : <Chevron />}
                  </button>
                </li>
              ))}
            </ul>
            {w.status === "connecting" ? <p className="wl-note">Waiting for your wallet…</p> : null}
            {w.error ? (
              // keyed by its words, so a new error arrives with its small shake again
              <p key={w.error} className="wl-note" data-tone="err" role="alert">
                {w.error}
              </p>
            ) : null}
            {w.mode === "live" && isMobile() ? <p className="wl-note">On a phone, Phantom and Solflare open embr inside their own app. Set the wallet to devnet.</p> : null}
          </>
        )}
      </div>
    </Picker>
  );
}

/*
  Whose door this is. A wallet app shows its own real mark (his rule, Dec 7: no quick glyphs, only
  real marks or icons made properly); email and the lab's test wallet use the app's own icon set.
*/
function WayMark({ way }: { way: WayKey | "Lab" | null }) {
  if (way === "Phantom" || way === "Solflare")
    return (
      <i className="wl-disc" data-mark="" aria-hidden="true">
        <Coin name={way === "Phantom" ? "phantom" : "solflare"} />
      </i>
    );
  // the row that needs no wallet: Google's own mark (it also takes an email code)
  if (way === "Email")
    return (
      <i className="wl-disc" data-brand="" aria-hidden="true">
        <Coin name="google" />
      </i>
    );
  return (
    <i className="wl-disc" aria-hidden="true">
      <NavIcon name="yours" />
    </i>
  );
}

function Chevron() {
  return (
    <svg className="wl-chev" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9.500 6.500 5.500 5.500-5.500 5.500" />
    </svg>
  );
}
