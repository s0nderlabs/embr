import { useEffect, useRef, useState } from "react";
import { type AllowanceItem, type ConfigResponse, type ErrorCode, type ExitPreview, explorerTx, type GpuId, type PositionItem, type TradePreview, gpuHours, gpuLabel, toBig, usd } from "@embr/client";
import { Coin } from "../brand/Coin";
import { invalidate, api, useQuery } from "../lib/data";
import { HoldButton } from "../chip/HoldButton";
import { Burst } from "../fx/Cursor";
import { cue } from "../fx/sound";
import { useStage } from "../lib/stage";
import { act, type ActOk, LIVE, STEP_WORDS } from "../lib/act";
import { AgentIcon } from "../shell/NavIcon";
import "./screens.css";

const day = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** A lock, said the way its owner said it. */
function holdSentence(p: PositionItem, month: string): string {
  const what = `${gpuHours(p.q)} of ${gpuLabel(p.gpu)}`;
  const forMonth = month ? ` for ${month}` : "";
  return p.side === "long" ? `Locked the cost of ${what}${forMonth}` : `Locked what ${what} earns${forMonth}`;
}

/** A side someone took and still holds: tokens, not a lock. */
export interface View {
  key: string;
  series: string;
  gpu: GpuId;
  side: "long" | "short";
  q: string;
  value: string;
}
function viewSentence(v: View, month: string): string {
  return `A view that ${gpuLabel(v.gpu)} gets ${v.side === "long" ? "pricier" : "cheaper"}${month ? ` in ${month}` : ""}, ${gpuHours(v.q)}`;
}

/** The agent you gave a budget to: what it has left, its limits, and the one way to end it. */
export function AgentCard({ a, onRevoke }: { a: AllowanceItem; onRevoke: () => void }) {
  const [sure, setSure] = useState(false);
  const spent = Number(toBig(a.spent));
  const budget = Math.max(1, Number(toBig(a.budget)));
  const share = Math.min(1, spent / budget); // how full to draw the ring; drawing only
  const live = a.state === "active";
  return (
    <>
      <article className="agent" data-live={live || undefined}>
        <header>
          {/claude/i.test(a.agentLabel) ? <Coin name="claude" className="lab-coin" /> : (
            // whose agent it is cannot be known (any client can use the link): the app's own agent icon, never a letter
            <span className="lab-coin lab-initial" data-ico="">
              <AgentIcon />
            </span>
          )}
          <div>
            <h3>{a.agentLabel}</h3>
            <p>{live ? "Trading inside the limits you set" : a.state === "revoked" ? "Disconnected" : a.state === "expired" ? "Its time ran out" : "Its budget is used up"}</p>
          </div>
          <svg className="agent-ring" viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="18" />
            <circle cx="22" cy="22" r="18" pathLength="1" strokeDasharray={`${share} 1`} />
          </svg>
        </header>
        <dl className="agent-figs">
          <div>
            <dt>Left to spend</dt>
            <dd className="tnum">{usd(a.escrow)}</dd>
          </div>
          <div>
            <dt>Most per trade</dt>
            <dd className="tnum">{usd(a.capPerTrade)}</dd>
          </div>
          <div>
            <dt>Trades today</dt>
            <dd className="tnum">
              {a.tradesToday} of {a.tradesPerDay}
            </dd>
          </div>
          <div>
            <dt>Ends</dt>
            <dd>{day(a.endTs)}</dd>
          </div>
        </dl>
        {live ? (
          sure ? (
            <div className="agent-sure">
              <p>What it already bought stays yours. It cannot trade again, and what is left of the budget comes back to you.</p>
              <span>
                <button type="button" className="mini" onClick={() => setSure(false)}>
                  Keep it
                </button>
                <button type="button" className="mini" data-kind="prime" onClick={onRevoke}>
                  Disconnect
                </button>
              </span>
            </div>
          ) : (
            <button type="button" className="mini agent-end" onClick={() => setSure(true)}>
              Disconnect
            </button>
          )
        ) : null}
      </article>
    </>
  );
}

/** A sale that was signed for and did not go through, in a seller's words (the shared words for
 *  these codes speak to a buyer: "Try fewer hours"). Any other code keeps its shared words. */
const NOT_SOLD: Partial<Record<ErrorCode, string>> = {
  NotEnoughLiquidity: "The buyers left before this could go through. Nothing was sold.",
  SlippageTooHigh: "The price moved before this could go through. Nothing was sold.",
  InsufficientFunds: "Your wallet does not hold enough test dollars to close this. Nothing was sold.",
};

/** What the sheet says when this cannot be sold right now, and whether asking again can help. */
type Stuck = { hero: string; sub: string; note: string; again: "Check again" | "Try again" | null };

const UNTOUCHED = "nothing is sold, nothing is taken";

/**
 * Why a sale cannot be had right now, by the quote's own reason. It used to say "not enough buyers"
 * for every refusal, over the refusal's placeholder figures ("$0.00", "-$2.25"), so a failed read of
 * the market looked like an empty one (his phone, Dec 9).
 */
function stuck(error: ErrorCode | undefined, lock: ExitPreview | undefined): Stuck {
  switch (error) {
    case "NotEnoughLiquidity":
      return {
        hero: "No buyers right now",
        sub: UNTOUCHED,
        note: "Offers on this market are refreshed every few minutes, so buyers are usually back shortly. This checks again by itself.",
        again: "Check again",
      };
    case "SlippageTooHigh":
      return { hero: "The price moved", sub: UNTOUCHED, note: "The price changed while this was open. Check again to see the new one.", again: "Check again" };
    case "InsufficientFunds":
      if (lock?.needsUsd)
        return {
          hero: `Needs ${usd(lock.needsUsd)} more`,
          sub: "in test dollars, in your wallet",
          note: `Closing first pays back the ${usd(lock.repay)} this lock has paid you, then sells its hours. Your wallet has to hold that for a moment.`,
          again: "Check again",
        };
      // a view whose tokens have moved since the page drew it
      return {
        hero: "Not all here now",
        sub: UNTOUCHED,
        note: "Your wallet no longer holds all of this, so it cannot be sold as shown. Close this and open it again from Yours.",
        again: null,
      };
    case "MonthFinal":
      return { hero: "Month over", sub: "there is nothing left to sell", note: "This month has ended. What it is worth is collected in Yours instead.", again: null };
    case "PositionClosed":
      return { hero: "Already closed", sub: "there is nothing left to sell", note: "This lock was closed already.", again: null };
    case "NotTradeLot":
      return { hero: "Too small to sell", sub: UNTOUCHED, note: "This is less than the smallest amount the market trades.", again: null };
  }
  // the market could not be read, or the request itself failed: not a statement about buyers
  return { hero: "No price just now", sub: UNTOUCHED, note: "Could not get a price just now. What you hold is untouched. Try again in a moment.", again: "Try again" };
}

/**
 * Selling back a lock or a view: what you get, said before you do it. `onSold` reports a sale the
 * moment it lands (the done screen can be closed any way, and the page still has to know); `onDone`
 * closes the sheet.
 */
export function SellBack({ what, month, wallet, onSold, onDone }: { what: PositionItem | View; month: string; wallet: string; onSold: (done: ActOk) => void; onDone: () => void }) {
  const isView = "key" in what;
  const exit = useQuery<ExitPreview>(isView ? null : `exit:${what.address}`, () =>
    api.preview<ExitPreview>({ kind: "exit", position: (what as PositionItem).address, owner: wallet }),
  );
  const sale = useQuery<TradePreview>(isView ? `sale:${what.key}:${what.q}` : null, () =>
    api.preview<TradePreview>({ kind: "trade", series: what.series, side: what.side, action: "sell", q: what.q }),
  );
  const config = useQuery<ConfigResponse>("config", () => api.config());
  const { fx } = useStage();
  const [busy, setBusy] = useState(false);
  // live only: the step the transaction is on, in plain words
  const [step, setStep] = useState<string | null>(null);
  // false, or the plain reason it did not go through
  const [refused, setRefused] = useState<string | false>(false);
  // waiting for a fresh price: on opening (a kept one may be old), after Check again, and after a
  // sale that was refused. Nothing can be held on until it lands.
  const [requoting, setRequoting] = useState(true);
  // the price that was held on: the sheet stays on it while the sale is in flight
  const [held, setHeld] = useState<{ exit?: ExitPreview; sale?: TradePreview } | null>(null);
  // sold: what came back (or was paid back), from the price that was held on
  const [sold, setSold] = useState<{ res: ActOk; amount: string; owes: boolean } | null>(null);
  // one hold, one transaction: the button's own disabling only takes hold on the next render
  const inFlight = useRef(false);
  // a quote from an earlier look is stale: ask again whenever this sheet opens
  const quoteKey = isView ? `sale:${what.key}:${what.q}` : `exit:${what.address}`;
  useEffect(() => invalidate(quoteKey), [quoteKey]);

  const quote = isView ? sale : exit;
  // a fresh answer (or a failed ask) ends the wait; so does six seconds, so nothing waits for ever
  const seen = useRef(quote.data);
  useEffect(() => {
    if (seen.current === quote.data && !quote.error) return;
    seen.current = quote.data;
    setRequoting(false);
  }, [quote.data, quote.error]);
  useEffect(() => {
    if (!requoting) return;
    const t = window.setTimeout(() => setRequoting(false), 6_000);
    return () => window.clearTimeout(t);
  }, [requoting]);

  // While a sale is in flight the sheet stays on the price that was held on. The sale landing asks
  // every price again, and this one then answers "already closed" a moment before the sale reports.
  const frozen = busy && held !== null;
  const exitQ = frozen ? held.exit : exit.data;
  const saleQ = frozen ? held.sale : sale.data;
  const data = isView ? saleQ : exitQ;
  // a refresh that failed keeps the last answer on screen (lib/data): a price that could not be
  // checked again is not one to sell on
  const failed = !frozen && Boolean(quote.error);
  const asking = data === undefined && !failed;
  const ok = !failed && data?.ok === true;
  const why = asking || ok ? null : failed ? stuck(undefined, undefined) : stuck(data?.error, exitQ);
  // A lock's sale first pays back what the lock has paid out, then sells its hours. When the hours
  // sell for less than that, the wallet ends lower: say "you pay back", never a negative "comes back".
  const net = ok && exitQ ? toBig(exitQ.net) : 0n;
  const owes = net < 0n;
  const amount = !ok ? null : saleQ ? saleQ.cost : (owes ? -net : net).toString();

  // while it cannot be sold for a reason that passes, look again every so often
  const retry = why?.again && !sold ? quoteKey : null;
  useEffect(() => {
    if (!retry) return;
    const t = window.setInterval(() => invalidate(retry), 20_000);
    return () => window.clearInterval(t);
  }, [retry]);

  if (sold)
    return (
      <div className="sign" data-phase="done">
        <div className="sign-done">
          <span className="sign-check" aria-hidden="true">
            <svg viewBox="0 0 48 48">
              <path d="M14 25.5 21 32l13.5-15" />
            </svg>
            {fx ? <Burst /> : null}
          </span>
          <h3>Sold back.</h3>
          {/* "about": the figure is the price that was held on; the sale takes the best prices there
              are when it lands, and nothing here reads the settled amount back */}
          <p>
            {sold.owes ? (
              <>
                You paid back about <b className="tnum">{usd(sold.amount)}</b> in test dollars.
              </>
            ) : (
              <>
                About <b className="tnum">{usd(sold.amount)}</b> is back in your wallet, in test dollars.
              </>
            )}
            {isView ? "" : " The lock is closed and its daily payouts have stopped."}
          </p>
          {LIVE && config.data ? (
            <a className="seen" data-cur="Open" href={explorerTx(sold.res.signature, config.data.explorer)} target="_blank" rel="noreferrer">
              See it
            </a>
          ) : null}
          <button type="button" className="pill" data-kind="prime" onClick={onDone}>
            Done
          </button>
        </div>
      </div>
    );

  return (
    <div className="sign" data-phase={refused && !why ? "failed" : undefined}>
      <p className="sign-eyebrow">Sell back</p>
      <h3 className="sign-say">{isView ? viewSentence(what, month) : holdSentence(what, month)}.</h3>
      <div className="sign-hero">
        {why ? (
          // no figure here: the refusal's own figures are placeholders, not an answer
          <span className="sign-amount" data-quiet="">
            {why.hero}
          </span>
        ) : (
          <span className="sign-amount tnum">{amount ? usd(amount) : "…"}</span>
        )}
        <span className="sign-sub">{why ? why.sub : asking ? "checking the price" : owes ? "you pay back now, in test dollars" : "comes back to you now, in test dollars"}</span>
      </div>
      <p className="sign-note">
        {why
          ? why.note
          : refused
            ? refused
            : isView
              ? "This sells all of it at the best prices on offer."
              : // The transaction pays back what the lock has paid out so far, then sells its hours; the
                // figure above is what is left. (It used to say "what it already paid you stays yours",
                // which the transaction does not do: the docs' claim check caught it, Dec 8.)
                owes && exitQ
                ? `This ends the lock. It has paid you ${usd(exitQ.repay)} so far, and its hours sell for ${usd(exitQ.proceeds)} today, so you pay back the difference. The daily payouts stop.`
                : ok && exitQ && toBig(exitQ.repay) > 0n
                  ? `This ends the lock. Its hours sell for ${usd(exitQ.proceeds)}, and the ${usd(exitQ.repay)} it has paid you so far is paid back out of that. The daily payouts stop.`
                  : "This ends the lock and sells its hours. The daily payouts stop."}
      </p>
      {why ? (
        // nothing to hold on: the one control is the one thing that can be done now
        <button
          type="button"
          className="pill"
          data-kind="prime"
          disabled={requoting && why.again !== null}
          onClick={() => {
            if (!why.again) return onDone();
            setRequoting(true);
            invalidate(quoteKey);
          }}
        >
          {!why.again ? "Close" : requoting ? "Checking…" : why.again}
        </button>
      ) : (
        /* a hold, like the lock that made it (his word, Dec 9): selling back is as final as buying, so
           one tap must not do it. Red, because it ends something. */
        <HoldButton
          tone="sell"
          disabled={!ok || requoting}
          busy={busy}
          onFire={async () => {
            if (amount === null || inFlight.current) return;
            inFlight.current = true;
            // what the done screen says is fixed here, from the price that was held on: the quote is
            // asked again as soon as the sale lands, and then describes a lock that is gone
            const got = { amount, owes };
            setHeld({ exit: exit.data, sale: sale.data });
            setBusy(true);
            setRefused(false);
            // lab: the mock; live: a real transaction from the connected wallet (src/lib/act.ts)
            const res = await act(
              isView
                ? { type: what.side === "long" ? "sellLong" : "sellShort", owner: wallet, series: what.series, q: what.q }
                : { type: "exitPosition", owner: wallet, position: what.address },
              { onStep: (s) => setStep(STEP_WORDS[s]) },
            );
            inFlight.current = false;
            setStep(null);
            setBusy(false);
            if (res.ok) {
              setSold({ res, ...got });
              onSold(res);
              cue("done");
              return;
            }
            // refused or unreachable: stay open and say so, instead of closing as if it had sold.
            // The price it was held on is the one that just failed: wait for a new one.
            setRefused(NOT_SOLD[res.error] ?? res.message);
            setRequoting(true);
            invalidate(quoteKey);
          }}
        >
          {busy ? (step ?? "Selling…") : requoting ? "Checking the price…" : refused ? "Hold to try again" : "Hold to sell back"}
        </HoldButton>
      )}
    </div>
  );
}
