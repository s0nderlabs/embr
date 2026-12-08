import { useEffect, useState, Fragment } from "react";
import {
  type ActivityItem,
  type AllowanceItem,
  type ConfigResponse,
  explorerTx,
  type HoldingsResponse,
  type IntentItem,
  type PositionItem,
  type SeriesItem,
  gpuHours,
  gpuLabel,
  toBig,
  usd,
  shortAddress,
  type OrdersResponse,
  isOwnPrice,
  isDemoGpu, floorUnits, LOT } from "@embr/client";
import { Coin } from "../brand/Coin";
import { KindIcon } from "../chip/KindMenu";
import { Roll } from "../chip/Roll";
import { Picker } from "../chip/Picker";
import { api, invalidate, useQuery } from "../lib/data";
import { act as doAct, actCollect, type ActResult, LIVE } from "../lib/act";
import { openWalletSheet } from "../wallet/store";
import { setStage } from "../lib/stage";
import { useThumb } from "../lib/thumb";
import { cue } from "../fx/sound";
import { setAside, rateOf } from "../chip/model";
import { AgentConnect } from "./AgentConnect";
import { AskRow } from "./AgentAsk";
import { AgentCard, SellBack, type View } from "../screens/Yours";

/*
  Yours, as a place in the new layout (Dec 6, his note: the single list "looks too plain").

  The same grammar as Labs and News: one title, then a few large tiles that say the three sums
  that matter (what has been paid to you, what is waiting to be collected, what your views are
  worth), then what you hold as rows that each carry a small true picture: how far through its
  month a lock is. Every figure is the API's own; nothing is worked out here beyond adding up.
*/

const sum = (xs: string[]) => xs.reduce((a, x) => a + toBig(x), 0n).toString();
const day = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const when = (ts: number) => new Date(ts * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** How far through its month a market is: the picture each lock carries. */
function Month({ of: s }: { of: SeriesItem | undefined }) {
  if (!s) return <span className="hm-mo" />;
  const share = s.n ? Math.min(1, s.k / s.n) : 0;
  const running = s.status !== "upcoming" && s.k < s.n;
  return (
    <span className="hm-mo">
      <span className="hm-mo-bar" aria-hidden="true">
        <i style={{ width: `${share * 100}%` }} />
      </span>
      <small>
        {s.status === "upcoming" ? `Starts ${day(s.startTs)}` : s.k >= s.n ? "Month over" : `Day ${s.k} of ${s.n}`}
        {/* on the demo's fast clock the next day is minutes away: say how many, so it is worth waiting for */}
        {s.demo && running ? <NextDay at={s.nextFixTs} /> : null}
      </small>
    </span>
  );
}

/** "next day in 6:40", counting down; once the time has passed it waits for the day to be posted. */
function NextDay({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = Math.round(at - now);
  if (left <= 0) return <span className="hm-next"> · waiting for the next day</span>;
  return (
    <span className="hm-next tnum">
      {" "}
      · next day in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}

type Tab = "holding" | "waiting" | "agent" | "history";

export function YoursPage({ wallet }: { wallet: string | null }) {
  const positions = useQuery<PositionItem[]>(wallet ? `positions:${wallet}` : null, () => api.positions(wallet!));
  const intents = useQuery<IntentItem[]>(wallet ? `intents:${wallet}` : null, () => api.intents(wallet!));
  const allowances = useQuery<AllowanceItem[]>(wallet ? `agent:${wallet}` : null, () => api.agentAllowances(wallet!));
  const activity = useQuery<ActivityItem[]>(wallet ? `activity:${wallet}` : null, () => api.activity({ wallet: wallet!, limit: 8 }));
  const config = useQuery<ConfigResponse>("config", () => api.config());
  const series = useQuery<SeriesItem[]>("series:all", () => api.series());
  const holdings = useQuery<HoldingsResponse>(wallet ? `holdings:${wallet}` : null, () => api.holdings(wallet!));
  // orders waiting in an open book, and fills not yet moved to the wallet (Pro; docs/CONTRACT.md 7.1)
  const resting = useQuery<OrdersResponse>(wallet ? `orders:${wallet}` : null, () => api.orders(wallet!));
  const [leaving, setLeaving] = useState<PositionItem | View | null>(null);
  const [tab, setTab] = useState<Tab>("holding");
  const [pairing, setPairing] = useState(false);
  // Someone else filling your waiting order tells this wallet nothing, so while Waiting is open the
  // list of orders is read again every half minute.
  // (only for the wallet that is logged in, and not while the page is in a background tab)
  useEffect(() => {
    if (tab !== "waiting" || !wallet) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") invalidate(`orders:${wallet}`);
    }, 30_000);
    return () => window.clearInterval(t);
  }, [tab, wallet]);
  const tabsRef = useThumb<HTMLDivElement>(tab);
  // a change of tab arrives quicker and smaller than the page itself did
  const [swapped, setSwapped] = useState(false);
  // every hook sits above the logged-out return below: a hook after it would run on some renders
  // and not others, and logging in or out while this page is open would break it
  const [last, setLast] = useState<ActResult | null>(null);

  const head = (
    <header className="hm-hero hm-hero-split">
      <div>
        <p className="hm-label">Test dollars on devnet</p>
        <h1>Yours</h1>
      </div>
      {/* who is logged in: the way to the wallet sheet (address, test dollars, log out) */}
      {wallet ? (
        <button type="button" className="hm-src hm-who tnum" data-cur="Open" aria-label="Your wallet" onClick={openWalletSheet}>
          <i aria-hidden="true" />
          {shortAddress(wallet)}
        </button>
      ) : null}
    </header>
  );


  if (!wallet) {
    return (
      <div className="hm-page hm-place hm-mine">
        {head}
        <div className="hm-tile hm-mine-out">
          <p>Log in to see what is yours.</p>
          <button type="button" className="pill" data-kind="prime" onClick={openWalletSheet}>
            Log in
          </button>
        </div>
      </div>
    );
  }

  const open = (positions.data ?? []).filter((p) => !p.closed);
  // Only locks still open can be summed: a lock that is sold back closes its account on chain and
  // leaves the list, so this figure is labelled for what it is (it used to read "so far" and shrank).
  const paid = sum(open.map((p) => p.paid));
  const toCollect = open.filter((p) => !p.daily && toBig(p.claimable) > 0n);
  const ready = sum(toCollect.map((p) => p.claimable));
  const views: View[] = (holdings.data?.series ?? []).flatMap((h) => {
    const out: View[] = [];
    if (toBig(h.longBalance) > 0n) out.push({ key: `${h.series}:long`, series: h.series, gpu: h.gpu, side: "long", q: h.longBalance, value: h.longValue });
    if (toBig(h.shortBalance) > 0n) out.push({ key: `${h.series}:short`, series: h.series, gpu: h.gpu, side: "short", q: h.shortBalance, value: h.shortValue });
    return out;
  });
  const waiting = (intents.data ?? []).filter((r) => r.state === "open");
  const orders = resting.data?.orders ?? [];
  const filled = (resting.data?.unsettled ?? []).filter((u) => BigInt(u.q) > 0n || BigInt(u.usd) > 0n);
  const agents = allowances.data ?? [];
  // requests waiting for an answer are counted on the tab, so they are seen from Holding too
  const asks = agents.reduce((n, a) => n + a.pendingApprovals.length, 0);
  const history = activity.data ?? [];
  const seriesOf = (address: string) => series.data?.find((s) => s.address === address);
  // the price a waiting lock waits for, as the sentence said it (a rate; never the down side's own token price)
  const own = (r: IntentItem) => {
    const rate = rateOf(r.side, r.maxPrice, seriesOf(r.series));
    return rate ? `${gpuLabel(r.gpu)} at ${usd(rate)} or better` : `${gpuLabel(r.gpu)} at your price`;
  };
  // An order or a fill left in a month that is over can no longer trade. A demo month's book is
  // closed by the keeper, which sends everything back by itself; a real month's book is not, so
  // there the row says how to get it back (the engine's word, Dec 8: keeper.ts rollIfFinal is demo only).
  const isOver = (address: string) => seriesOf(address)?.status === "final";
  // a view whose month is over is not sold but collected: it has its own row and is left out of "if sold now"
  const live = views.filter((v) => !isOver(v.series));
  const worth = sum(live.map((v) => v.value));
  const liveViews = live.length;
  const over = (address: string): string | null => {
    const m = seriesOf(address);
    if (!m || !isOver(address)) return null;
    return isDemoGpu(m.gpu) ? "Month over. Coming back to your wallet" : "Month over. Take it back to your wallet";
  };
  // the month a row belongs to, with its chip where the row's title does not name one: nothing, and no separator, until the list of months is here
  const where = (address: string, chip = false) => {
    const m = seriesOf(address);
    return m ? `${chip ? `${gpuLabel(m.gpu)} ` : ""}${m.monthLabel} · ` : "";
  };
  const monthOf = (address: string) => seriesOf(address)?.monthLabel.split(" ")[0] ?? "";
  // (every action here goes through src/lib/act.ts, which refreshes what it touched: no second list to keep in step)
  // the last thing done here: its plain error, or (live) its signature to link
  const oops = last !== null && !last.ok;
  // lab: the mock; live: a real transaction from the connected wallet (src/lib/act.ts)
  const after = (res: ActResult, collected: boolean) => {
    setLast(res);
    // money arriving gets the same small pop a signed lock does
    if (res.ok && collected) cue("done");
  };
  const act = async (a: Parameters<typeof doAct>[0]) => after(await doAct(a), a.type === "collect" || a.type === "settleTokens");

  const tabs = (
    [
      { key: "holding", name: "Holding", n: open.length + views.length, show: true },
      { key: "waiting", name: "Waiting", n: waiting.length + orders.length + filled.length, show: waiting.length + orders.length + filled.length > 0 },
      // always there: it is also where an agent is connected in the first place
      { key: "agent", name: "Agent", n: agents.length + asks, show: true },
      { key: "history", name: "History", n: 0, show: history.length > 0 },
    ] as { key: Tab; name: string; n: number; show: boolean }[]
  ).filter((t) => t.show);
  const at = tabs.find((t) => t.key === tab) ? tab : "holding";

  /** Everything ready, in one transaction (one wallet prompt) when live. */
  const collect = async () => after(await actCollect(wallet, toCollect.map((p) => p.address)), true);
  // The three sums, said once: three tiles on a desktop; on a phone a pill and one card of two.
  const sums = {
    paid: { label: "Paid by your open locks", note: `${many(open.length, "lock", "locks")}, paid out daily`, num: usd(paid), go: false },
    collect: { label: "To collect", note: toCollect.length ? "Ready now" : "Nothing waiting", num: usd(ready), go: toCollect.length > 0 },
    views: { label: "Your views, if sold now", note: liveViews ? many(liveViews, "view", "views") : views.length ? "Month over: collect below" : "No views held", num: usd(worth), go: false },
  };

  return (
    <div className="hm-page hm-place hm-mine" data-in="">
      {head}

      {/*
        A phone only: the head of the page as the references open a money screen (Plasma One's
        home and lsa's runner app, measured Dec 5 and 6; his question on the stacked card, Dec 7:
        "what are the references told us"). ONE number leads, centred: what there is to spend. A
        small chip under it, then exactly two pills side by side (the dark one is the thing to do:
        collect what is ready, else go and lock a price), then one card with the other two sums
        split side by side. Never a stack of equal rows.
      */}
      <header className="hm-hero hm-minehero">
        <p className="hm-label">In your wallet</p>
        <p className="hm-minehero-num tnum">{holdings.data ? <Roll text={usd(holdings.data.tusd)} /> : "…"}</p>
        <p className="hm-minehero-chip">
          <i aria-hidden="true" />
          Test dollars on devnet
        </p>
        <div className="hm-minehero-go">
          {sums.collect.go ? (
            <button type="button" className="pill" data-kind="prime" onClick={collect}>
              Collect {sums.collect.num}
            </button>
          ) : (
            <button type="button" className="pill" data-kind="prime" onClick={() => setStage({ panel: "chart" })}>
              Lock a price
            </button>
          )}
          {/* the one way to the wallet sheet here: address, test dollars, log out */}
          <button type="button" className="pill" data-kind="soft" data-cur="Open" onClick={openWalletSheet}>
            Wallet
          </button>
        </div>
      </header>
      <section className="hm-tile hm-minepair" aria-label="Your totals">
        {[sums.paid, sums.views].map((x) => (
          <div key={x.label}>
            <p className="hm-sum-label">{x.label}</p>
            <p className="hm-minepair-num tnum">
              <Roll text={x.num} />
            </p>
            <p className="hm-sum-note">{x.note}</p>
          </div>
        ))}
      </section>

      <div className="hm-sums">
        {[sums.paid, sums.collect, sums.views].map((x) => (
          <section key={x.label} className="hm-tile hm-sum" data-live={x.go ? "" : undefined}>
            <p className="hm-sum-label">{x.label}</p>
            <p className="hm-sum-num tnum">
              <Roll text={x.num} />
            </p>
            {/* a button takes the note's place (the tile's own note for it would only say "ready") */}
            {x.go ? (
              <button type="button" className="pill hm-sum-go" data-kind="prime" onClick={collect}>
                Collect
              </button>
            ) : (
              <p className="hm-sum-note">{x.note}</p>
            )}
          </section>
        ))}
      </div>

      {oops ? (
        <p className="hm-mine-oops" role="status">
          {last && !last.ok ? last.message : "That did not go through. Nothing changed."}
        </p>
      ) : null}
      {LIVE && last?.ok && config.data ? (
        <a className="seen" data-cur="Open" href={explorerTx(last.signature, config.data.explorer)} target="_blank" rel="noreferrer">
          See it
        </a>
      ) : null}
      {tabs.length > 1 ? (
        <div ref={tabsRef} className="hm-mine-tabs" role="tablist" aria-label="Yours">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={at === t.key} onClick={() => {
                setSwapped(true);
                setTab(t.key);
              }}>
              {t.name}
              {t.n ? <i className="tnum">{t.n}</i> : null}
            </button>
          ))}
        </div>
      ) : null}

      <div key={at} className="hm-mine-panel" data-swap={swapped || undefined}>
      {at === "holding" ? (
        open.length || views.length ? (
          <ul className="hm-tile hm-held">
            {open.map((p) => {
              // A lock whose month is over is not sold back either (the engine's word, Dec 8: the
              // claim at the month's last day pays what is left and closes the lock, and the keeper
              // presses it for everyone). So the row no longer opens Sell back, and whatever is
              // still waiting is collected here, also on a lock that is paid out daily.
              const ended = isOver(p.series);
              return (
              <li key={p.address}>
                <button type="button" className="hm-held-main" disabled={ended} onClick={() => setLeaving(p)} aria-label={`${gpuLabel(p.gpu)} ${monthOf(p.series)}: ${ended ? "month over" : "sell back"}`}>
                  <Coin name="nvidia" className="hm-mark" />
                  <span className="hm-held-what">
                    <b>
                      {gpuLabel(p.gpu)} · {monthOf(p.series)}
                    </b>
                    <small>
                      <KindIcon kind={p.side === "long" ? "cost" : "income"} />
                      {p.side === "long" ? "Cost lock" : "Income lock"} · {gpuHours(p.q)}
                    </small>
                  </span>
                  <Month of={seriesOf(p.series)} />
                </button>
                {(ended || !p.daily) && toBig(p.claimable) > 0n ? (
                  <button type="button" className="hm-src" onClick={() => void act({ type: "collect", owner: wallet, position: p.address })}>
                    Collect {usd(p.claimable)}
                  </button>
                ) : null}
                <span className="hm-held-val">
                  <b className="tnum">{usd(p.paid)}</b>
                  <small>paid so far</small>
                </span>
              </li>
              );
            })}
            {views.map((v) => {
              // A view held to the end of its month is not sold: its order book is closed by then, so
              // Sell back could only say "$0.00, not enough buyers" (found in the Dec 8 production
              // test). It is paid at the month's final value instead, which is what `value` already
              // is for a finished month, and collecting it is one tap like any other collect.
              const ended = isOver(v.series);
              // only whole lots settle (the program refuses the rest), so a stray few units sent to the
              // wallet cannot stop the collect: what is collected is the balance rounded down to a lot
              const whole = floorUnits(v.q, LOT);
              return (
              <li key={v.key}>
                <button type="button" className="hm-held-main" disabled={ended} onClick={() => setLeaving(v)} aria-label={`${gpuLabel(v.gpu)} ${monthOf(v.series)}: ${ended ? "month over" : "sell"}`}>
                  <Coin name="nvidia" className="hm-mark" />
                  <span className="hm-held-what">
                    <b>
                      {gpuLabel(v.gpu)} · {monthOf(v.series)}
                    </b>
                    <small>
                      <KindIcon kind="view" />
                      View: {v.side === "long" ? "pricier" : "cheaper"} · {gpuHours(v.q)}
                    </small>
                  </span>
                  <Month of={seriesOf(v.series)} />
                </button>
                {ended && toBig(whole) > 0n ? (
                  <button type="button" className="hm-src" onClick={() => void act({ type: "settleTokens", owner: wallet, series: v.series, side: v.side, q: whole })}>
                    Collect
                  </button>
                ) : null}
                <span className="hm-held-val">
                  <b className="tnum">{usd(v.value)}</b>
                  <small>{ended ? "to collect" : "if sold now"}</small>
                </span>
              </li>
              );
            })}
          </ul>
        ) : (
          <p className="hm-tile hm-mine-empty">Nothing held yet. What you lock shows up here.</p>
        )
      ) : at === "waiting" ? (
        <ul className="hm-tile hm-held">
          {/* filled hours or dollars still inside the market: one tap moves them to the wallet */}
          {filled.map((u) => (
            <li key={`f:${u.series}:${u.side}`}>
              <span className="hm-held-main">
                <i className="hm-mark hm-mark-ico" aria-hidden="true">
                  <KindIcon kind="view" />
                </i>
                <span className="hm-held-what">
                  <b>
                    Filled: {[BigInt(u.q) > 0n ? gpuHours(u.q) : "", BigInt(u.usd) > 0n ? usd(u.usd) : ""].filter(Boolean).join(" and ")}
                  </b>
                  <small>
                    {`${where(u.series, true)}${u.side === "long" ? "Long" : "Short"} · ${over(u.series) ?? "ready to move to your wallet"}`}
                  </small>
                </span>
              </span>
              <button type="button" className="hm-src" onClick={() => void act({ type: "withdrawFills", owner: wallet, series: u.series, side: u.side })}>
                Withdraw
              </button>
              <span className="hm-held-val">
                <b className="tnum">{BigInt(u.q) > 0n ? gpuHours(u.q) : usd(u.usd)}</b>
                <small>filled</small>
              </span>
            </li>
          ))}
          {orders.map((o) => (
            <li key={`o:${o.series}:${o.side}:${o.id}`}>
              <span className="hm-held-main">
                <i className="hm-mark hm-mark-ico" aria-hidden="true">
                  <KindIcon kind="view" />
                </i>
                <span className="hm-held-what">
                  <b>
                    {o.way === "buy" ? "Buy" : "Sell"} {gpuHours(o.q)} of {gpuLabel(o.gpu)} at {usd(o.price)}
                  </b>
                  <small>{`${where(o.series)}${o.side === "long" ? "Long" : "Short"} · ${over(o.series) ?? "waiting in the order book"}`}</small>
                </span>
              </span>
              <button type="button" className="hm-src" onClick={() => void act({ type: "cancelLimit", owner: wallet, series: o.series, side: o.side, orders: [o.id] })}>
                Cancel
              </button>
              <span className="hm-held-val">
                <b className="tnum">{o.way === "buy" ? usd(setAside(o.price, o.q)) : gpuHours(o.q)}</b>
                <small>{o.way === "buy" ? "set aside" : "on offer"}</small>
              </span>
            </li>
          ))}
          {waiting.map((r) => (
            <li key={r.address}>
              <span className="hm-held-main">
                <i className="hm-mark hm-mark-ico" aria-hidden="true">
                  <KindIcon kind="if" />
                </i>
                <span className="hm-held-what">
                  <b>
                    {/* a lock waiting for its own price is a rule that is always ready: say the price it waits for */}
                    {isOwnPrice(r)
                      ? own(r)
                      : `If ${gpuLabel(r.gpu)} goes ${r.triggerKind} ${usd(r.triggerValue)}`}
                  </b>
                  <small>
                    {/* a month that is over can no longer fill: say so, and that cancelling brings the money back
                        (left alone it only comes back when the rule itself runs out). The sum is the row's own figure. */}
                    {isOver(r.series)
                      ? "Month over. Cancel to get it back"
                      : `${r.side === "long" ? "Cost lock" : "Income lock"} · ${gpuHours(r.q)} · ends ${day(r.expiry)}`}
                  </small>
                </span>
              </span>
              <button type="button" className="hm-src" onClick={() => void act({ type: "cancelIntent", owner: wallet, intent: r.address })}>
                Cancel
              </button>
              <span className="hm-held-val">
                <b className="tnum">{usd(r.escrow)}</b>
                <small>set aside</small>
              </span>
            </li>
          ))}
        </ul>
      ) : at === "agent" ? (
        <div className="hm-tile hm-mine-agent">
          {agents.map((a) => (
            <Fragment key={a.address}>
              {/* what this agent is waiting on you for comes first */}
              {a.pendingApprovals.map((id) => (
                <AskRow key={id} id={id} />
              ))}
              <AgentCard a={a} onRevoke={() => void act({ type: "revokeAgentAllowance", owner: wallet, allowance: a.address })} />
            </Fragment>
          ))}
          <div className="hm-agent-new" data-first={agents.length ? undefined : ""}>
            <p>
              <b>{agents.length ? "Another agent" : "Let an AI agent lock and trade for you"}</b>
              <small>{agents.length ? "Each one gets its own budget and its own link." : "It works inside a budget you set. What it buys is yours, and it cannot take money out."}</small>
            </p>
            <button type="button" className="pill" data-kind={agents.length ? "soft" : "prime"} data-cur="Open" onClick={() => setPairing(true)}>
              Connect an agent
            </button>
          </div>
        </div>
      ) : (
        <ul className="hm-tile hm-held hm-held-log">
          {history.map((e) => (
            <li key={e.id}>
              <span className="hm-held-main">
                <span className="hm-held-what">
                  <b>{e.summary}</b>
                </span>
              </span>
              <span className="hm-held-val">
                <small>{when(e.ts)}</small>
                {/* the transaction itself, one tap away (his note, Dec 7); the lab has no real ones to show */}
                {LIVE && e.signature && config.data ? (
                  <a className="seen" data-cur="Open" href={explorerTx(e.signature, config.data.explorer)} target="_blank" rel="noreferrer">
                    See it
                  </a>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      </div>

      <Picker open={leaving !== null} onClose={() => setLeaving(null)} mode="sheet" label="Sell back" width={440}>
        {leaving ? (
          <SellBack
            what={leaving}
            month={monthOf(leaving.series)}
            wallet={wallet}
            onDone={(done) => {
              setLeaving(null);
              if (done) setLast(done);
            }}
          />
        ) : null}
      </Picker>
      <AgentConnect wallet={wallet} open={pairing} onClose={() => setPairing(false)} />
    </div>
  );
}
