import { useEffect, useState } from "react";
import { type AllowanceItem, type ExitPreview, type GpuId, type PositionItem, type TradePreview, gpuHours, gpuLabel, toBig, usd } from "@embr/client";
import { Coin } from "../brand/Coin";
import { invalidate, api, useQuery } from "../lib/data";
import { HoldButton } from "../chip/HoldButton";
import { act, type ActOk, STEP_WORDS } from "../lib/act";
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

/** Selling back a lock or a view: what you get, said before you do it. */
export function SellBack({ what, month, wallet, onDone }: { what: PositionItem | View; month: string; wallet: string; onDone: (done?: ActOk) => void }) {
  const isView = "key" in what;
  const exit = useQuery<ExitPreview>(isView ? null : `exit:${what.address}`, () =>
    api.preview<ExitPreview>({ kind: "exit", position: (what as PositionItem).address, owner: wallet }),
  );
  const sale = useQuery<TradePreview>(isView ? `sale:${what.key}:${what.q}` : null, () =>
    api.preview<TradePreview>({ kind: "trade", series: what.series, side: what.side, action: "sell", q: what.q }),
  );
  const [busy, setBusy] = useState(false);
  // live only: the step the transaction is on, in plain words
  const [step, setStep] = useState<string | null>(null);
  // false, or the plain reason it did not go through
  const [refused, setRefused] = useState<string | false>(false);
  // a quote from an earlier look is stale: ask again whenever this sheet opens
  const quoteKey = isView ? `sale:${what.key}:${what.q}` : `exit:${what.address}`;
  useEffect(() => invalidate(quoteKey), [quoteKey]);
  const back = isView ? sale.data?.cost : exit.data?.net;
  const ok = isView ? sale.data?.ok : exit.data?.ok;
  const settled = isView ? sale.data !== undefined : exit.data !== undefined;
  return (
    <div className="sign">
      <p className="sign-eyebrow">Sell back</p>
      <h3 className="sign-say">{isView ? viewSentence(what, month) : holdSentence(what, month)}.</h3>
      <div className="sign-hero">
        <span className="sign-amount tnum">{back ? usd(back) : "…"}</span>
        <span className="sign-sub">comes back to you now, in test dollars</span>
      </div>
      <p className="sign-note">
        {refused
          ? refused
          : settled && !ok && !isView && exit.data?.error === "InsufficientFunds" && exit.data.needsUsd
          ? `Closing needs ${usd(exit.data.needsUsd)} test dollars in your wallet for a moment. It comes straight back.`
          : settled && !ok
          ? "There are not enough buyers for this right now. Try again in a little while."
          : isView
            ? "This sells all of it at the best prices on offer."
            : // The transaction pays back what the lock has paid out so far, then sells its hours; the
              // figure above is what is left. (It used to say "what it already paid you stays yours",
              // which the transaction does not do: the docs' claim check caught it, Dec 8.)
              exit.data && BigInt(exit.data.repay) > 0n
              ? `This ends the lock. Its hours sell for ${usd(exit.data.proceeds)}, and the ${usd(exit.data.repay)} it has paid you so far is paid back out of that. The daily payouts stop.`
              : "This ends the lock and sells its hours. The daily payouts stop."}
      </p>
      {/* a hold, like the lock that made it (his word, Dec 9): selling back is as final as buying, so
          one tap must not do it. Red, because it ends something. */}
      <HoldButton
        tone="sell"
        disabled={!ok}
        busy={busy}
        onFire={async () => {
          setBusy(true);
          setRefused(false);
          // lab: the mock; live: a real transaction from the connected wallet (src/lib/act.ts)
          const res = await act(
            isView
              ? { type: what.side === "long" ? "sellLong" : "sellShort", owner: wallet, series: what.series, q: what.q }
              : { type: "exitPosition", owner: wallet, position: what.address },
            { onStep: (s) => setStep(STEP_WORDS[s]) },
          );
          setStep(null);
          if (res.ok) return onDone(res);
          // refused or unreachable: stay open and say so, instead of closing as if it had sold
          setRefused(res.message);
          setBusy(false);
          invalidate(quoteKey);
        }}
      >
        {busy ? (step ?? "Selling…") : refused ? "Hold to try again" : "Hold to sell back"}
      </HoldButton>
    </div>
  );
}
