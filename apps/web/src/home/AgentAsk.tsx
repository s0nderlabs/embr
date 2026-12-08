/*
  An agent asking for more than its limit per trade (docs/CONTRACT.md section 8, step 4). The agent
  cannot go above the limit on its own: it leaves a request, and only the owner's signature turns it
  into a trade. Until the Dec 7 devnet test the web app had nowhere to answer one.

  Three pieces, one sheet:
   - `AskRow`: the request as a line above the agent's card in Yours;
   - `ApproveHost`: the sheet itself, mounted once for the whole app;
   - the link the agent hands out, /approve/<id>, which opens the same sheet from anywhere.

  There is no "decline": on chain a request is either approved by its owner or left to run out, so
  the second button is "Not now" and the sheet says when it runs out. The price shown is worked out
  again each time the request is read, so "about" is today's price, not the price when it asked.
*/
import { useEffect, useState, useSyncExternalStore } from "react";
import { type ApprovalItem, type ConfigResponse, type ErrorCode, explorerTx, gpuHours, gpuLabel, type SeriesItem, shortAddress, usd } from "@embr/client";
import { HoldButton } from "../chip/HoldButton";
import { rateOf, setAside } from "../chip/model";
import { Picker } from "../chip/Picker";
import { Roll } from "../chip/Roll";
import { Burst } from "../fx/Cursor";
import { cue } from "../fx/sound";
import { act, LIVE, STEP_WORDS } from "../lib/act";
import { api, invalidate, useQuery } from "../lib/data";
import { setStage, useStage } from "../lib/stage";
import { AgentIcon } from "../shell/NavIcon";
import { openWalletSheet } from "../wallet/store";

/* ---- which request is open (one at a time, from a row or from the link) ---- */

/**
 * The id in /approve/<id>, if that is how the page was opened. Any plain word is taken, not only one
 * shaped like a real id: a mistyped or cut-off link then opens the sheet, which says the request
 * cannot be found, where it used to show the first page with no word about it (Dec 8 production test).
 */
function linked(): string | null {
  const m = /^\/approve\/([A-Za-z0-9]{1,64})\/?$/.exec(typeof location === "undefined" ? "" : location.pathname);
  return m?.[1] ?? null;
}

let asked: string | null = linked();
/** True while an approval is with the wallet or the chain: the sheet stays until it has answered. */
let signing = false;
const subs = new Set<() => void>();
export function openApproval(id: string | null): void {
  // Esc or a tap outside while it signs would drop the answer and offer the hold a second time
  if (signing) return;
  asked = id;
  for (const fn of subs) fn();
}
const useAsked = () =>
  useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => asked,
  );

/* ---- reading a request ---- */

const useApproval = (id: string | null) => useQuery<ApprovalItem>(id ? `approval:${id}` : null, () => api.agentApproval(id!));

/** "lock the cost of 15 GPU-hours of H100 demo for April" */
function what(a: ApprovalItem, series: SeriesItem | undefined): string {
  const verb = a.daily ? (a.side === "long" ? "lock the cost of" : "lock the income of") : a.side === "long" ? "buy" : "buy the down side of";
  const month = series ? ` for ${series.monthLabel.split(" ")[0]}` : "";
  return `${verb} ${gpuHours(a.q)} of ${gpuLabel(a.gpu)}${month}`;
}
/** "today 6:43 AM", "tomorrow 6:43 AM", "Mon 6:43 AM", "Dec 14, 6:43 AM": a request can run out days from now. */
function clock(ts: number): string {
  const d = new Date(ts * 1000);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(d) - midnight(new Date())) / 86_400_000);
  if (days === 0) return `today ${time}`;
  if (days === 1) return `tomorrow ${time}`;
  if (days === -1) return `yesterday ${time}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/** Said without "your": with no owner on record the sheet cannot know whose agent it was. */
const DISCONNECTED = "The agent this came from was disconnected, so this request cannot go ahead.";

/** The chain and the server count the expiry second itself as too late. */
const over = (a: ApprovalItem, now: number) => a.state === "expired" || (a.state === "pending" && now >= a.expiresTs);

/** Why a request cannot go through right now, from what the preview says, and whether asking again could help. */
function blocked(error: ErrorCode | undefined): string {
  switch (error) {
    case "NotEnoughLiquidity":
    case "FillIncomplete":
      return "There are not that many hours on offer right now, so this cannot go through. Your agent can ask again later.";
    case "MonthFinal":
      return "This month has ended, so nothing more can be locked in it.";
    case "InsufficientFunds":
    case "EscrowShort":
      return "What is left of the agent's budget does not cover this.";
    case "PriceAboveMax":
    case "SlippageTooHigh":
      return "The price has moved past the most your agent may pay, so this cannot go through right now. It can ask again.";
    default:
      return "This cannot go through right now.";
  }
}

/** A pending request, as a line above its agent's card. */
export function AskRow({ id }: { id: string }) {
  const q = useApproval(id);
  const series = useQuery<SeriesItem[]>("series:all", () => api.series());
  const a = q.data;
  const expires = a?.state === "pending" ? a.expiresTs : null;
  const [gone, setGone] = useState(false);
  // when it runs out, the row goes and the list (and the tab's count) is read again, so they agree
  useEffect(() => {
    if (expires === null) return;
    const ms = expires * 1000 - Date.now();
    if (ms <= 0) {
      setGone(true);
      return;
    }
    const t = window.setTimeout(() => {
      setGone(true);
      invalidate("agent:", "approval:");
    }, Math.min(ms, 2 ** 31 - 1));
    return () => window.clearTimeout(t);
  }, [expires]);
  if (!a || a.state !== "pending" || gone) return null;
  return (
    <button type="button" className="agq" data-cur="Open" onClick={() => openApproval(id)}>
      <i className="agq-dot" aria-hidden="true" />
      <span className="agq-what">
        <b>Your agent asks to {what(a, series.data?.find((s) => s.address === a.series))}</b>
        <small>
          Up to {usd(setAside(a.maxPrice, a.q))} from its budget · runs out {clock(a.expiresTs)}
        </small>
      </span>
      <span className="agq-go">Review</span>
    </button>
  );
}

/* ---- the sheet ---- */

export function ApproveHost({ wallet }: { wallet: string | null }) {
  const id = useAsked();
  // the link opens over Yours, where the agent lives
  useEffect(() => {
    if (linked()) setStage({ panel: "yours", mode: "say" });
  }, []);
  const close = () => {
    openApproval(null);
    // the address bar goes back to the app itself, so a reload does not reopen an answered request
    if (linked()) history.replaceState(null, "", "/");
  };
  // the last request stays drawn while the sheet slides out (the sheet outlives `id` by its closing motion)
  const [shown, setShown] = useState(id);
  if (id && id !== shown) setShown(id);
  return (
    <Picker open={id !== null} onClose={close} mode="sheet" label="Your agent asks" width={460}>
      {shown ? <Ask key={shown} id={shown} wallet={wallet} onClose={close} /> : null}
    </Picker>
  );
}

function Ask({ id, wallet, onClose }: { id: string; wallet: string | null; onClose: () => void }) {
  const { fx } = useStage();
  const q = useApproval(id);
  const series = useQuery<SeriesItem[]>("series:all", () => api.series());
  const [phase, setPhase] = useState<"review" | "signing" | "done">("review");
  const [why, setWhy] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const config = useQuery<ConfigResponse>("config", () => api.config());
  // a request can run out while the sheet is open: look at the clock, not only at what was fetched
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1_000);
    return () => window.clearInterval(t);
  }, []);

  const a = q.data;
  const p = a?.preview;
  const ranOut = a ? over(a, now) : false;

  async function approve() {
    if (!a || !wallet || phase === "signing" || signing || over(a, Math.floor(Date.now() / 1000))) return;
    signing = true;
    setPhase("signing");
    setWhy(null);
    setStep(null);
    // (act() refreshes the agent and this request itself when it is done)
    const res = await act({ type: "approveAgentTrade", owner: wallet, approval: a.id }, { onStep: (s) => setStep(STEP_WORDS[s]) });
    signing = false;
    setStep(null);
    if (res.ok) {
      setSig(res.signature);
      setPhase("done");
      cue("done");
    } else {
      setWhy(res.message);
      setPhase("review");
    }
  }

  // every state that is not "a pending request this wallet can answer" is one plain line and Close
  // What the request has become is said first, whoever is looking: a dead request opened from
  // another wallet must not be told to "log in with that one". Only a live one asks whose it is.
  const plain = !wallet
    ? "Log in to see what your agent asks."
    : q.error && !a
      ? "This request cannot be found. It may have run out; your agent can ask again."
      : !a
        ? "…"
        : a.state === "rejected"
          ? // what a request becomes when its agent is disconnected (there is no decline)
            DISCONNECTED
          : a.state === "executed"
            ? "This one is already approved."
            : ranOut
              ? `This request ran out ${clock(a.expiresTs)}. The agent can ask again.`
              : !a.owner
                ? // an engine that has lost the agent's budget sends no owner: it was disconnected
                  DISCONNECTED
                : a.owner !== wallet
                  ? `This request is for another wallet (${shortAddress(a.owner)}). Log in with that one.`
                  : null;

  if (phase === "done" && a)
    return (
      <div className="sign" data-phase="done">
        <div className="sign-done">
          <span className="sign-check" aria-hidden="true">
            <svg viewBox="0 0 48 48">
              <path d="M14 25.5 21 32l13.5-15" />
            </svg>
            {fx ? <Burst /> : null}
          </span>
          <h3>Approved.</h3>
          <p>
            {gpuHours(a.q)} of {gpuLabel(a.gpu)}, paid from your agent's budget. It sits in Yours now.
          </p>
          {LIVE && sig && config.data ? (
            <a className="seen" data-cur="Open" href={explorerTx(sig, config.data.explorer)} target="_blank" rel="noreferrer">
              See it
            </a>
          ) : null}
          <button type="button" className="pill" data-kind="prime" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    );

  if (plain !== null || !a || !p)
    return (
      <div className="sign agq-sheet">
        <p className="sign-eyebrow">Your agent asks</p>
        <p className="agq-plain">{plain ?? "…"}</p>
        {!wallet ? (
          <button type="button" className="pill agx-go" data-kind="prime" onClick={openWalletSheet}>
            Log in
          </button>
        ) : (
          <button type="button" className="pill agx-go" data-kind="soft" onClick={onClose}>
            Close
          </button>
        )}
      </div>
    );

  const month = series.data?.find((s) => s.address === a.series);
  const most = setAside(a.maxPrice, a.q);
  return (
    <div className="sign agq-sheet" data-phase={phase}>
      <p className="sign-eyebrow">
        <AgentIcon /> Your agent asks
      </p>
      <h3 className="sign-say">It wants to {what(a, month)}.</h3>

      <div className="sign-hero">
        <span className="sign-sub">From its budget, about</span>
        <span className="sign-amount tnum">{p.ok ? <Roll text={usd(p.cost)} /> : usd(most)}</span>
      </div>

      <dl className="sign-rows">
        <div>
          <dt>At most</dt>
          <dd className="tnum">{usd(most)}</dd>
        </div>
        <div>
          {/* the down side is said as what it locks, the cap minus its price (never the token's own price as "the income") */}
          <dt>{a.side === "long" ? "At most, per hour" : month ? "An income of at least, per hour" : "Down-side price at most, per hour"}</dt>
          <dd className="tnum">{usd(rateOf(a.side, a.maxPrice, month) ?? a.maxPrice)}</dd>
        </div>
        {a.daily && p.ok ? (
          <div>
            <dt>Paid out daily, about</dt>
            <dd className="tnum">{usd(p.dailyPayEstimate)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Runs out</dt>
          <dd>{clock(a.expiresTs)}</dd>
        </div>
      </dl>

      <p className="sign-note">
        {why ??
          (p.ok
            ? `${a.reason} It is paid from the agent's budget, not from your wallet, and what it buys is yours.`
            : blocked(p.error))}
      </p>

      {p.ok ? (
        <HoldButton busy={phase === "signing"} onFire={() => void approve()}>
          {phase === "signing" ? (step ?? "Signing…") : why ? "Hold to try again" : "Hold to approve"}
        </HoldButton>
      ) : null}
      <button type="button" className="agq-later" onClick={onClose} disabled={phase === "signing"}>
        {p.ok ? "Not now" : "Close"}
      </button>
    </div>
  );
}
