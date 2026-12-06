import { useState } from "react";
import {
  type ActivityItem,
  type AllowanceItem,
  type HoldingsResponse,
  type IntentItem,
  type PositionItem,
  type SeriesItem,
  gpuHours,
  gpuLabel,
  toBig,
  usd,
} from "@embr/client";
import { Coin } from "../brand/Coin";
import { KindIcon } from "../chip/KindMenu";
import { Picker } from "../chip/Picker";
import { api, invalidate, useQuery } from "../lib/data";
import { setStage } from "../lib/stage";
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

type Tab = "holding" | "waiting" | "agent" | "history";

export function YoursPage({ wallet }: { wallet: string | null }) {
  const positions = useQuery<PositionItem[]>(wallet ? `positions:${wallet}` : null, () => api.positions(wallet!));
  const intents = useQuery<IntentItem[]>(wallet ? `intents:${wallet}` : null, () => api.intents(wallet!));
  const allowances = useQuery<AllowanceItem[]>(wallet ? `agent:${wallet}` : null, () => api.agentAllowances(wallet!));
  const activity = useQuery<ActivityItem[]>(wallet ? `activity:${wallet}` : null, () => api.activity({ wallet: wallet!, limit: 8 }));
  const series = useQuery<SeriesItem[]>("series:all", () => api.series());
  const holdings = useQuery<HoldingsResponse>(wallet ? `holdings:${wallet}` : null, () => api.holdings(wallet!));
  const [leaving, setLeaving] = useState<PositionItem | View | null>(null);
  const [tab, setTab] = useState<Tab>("holding");

  const head = (
    <header className="hm-hero">
      <p className="hm-label">Test dollars on devnet</p>
      <h1>Yours</h1>
    </header>
  );

  if (!wallet) {
    return (
      <div className="hm-page hm-place hm-mine">
        {head}
        <div className="hm-tile hm-mine-out">
          <p>Log in to see what is yours.</p>
          <button type="button" className="pill" data-kind="prime" onClick={() => setStage({ wallet: "fixture" })}>
            Log in
          </button>
        </div>
      </div>
    );
  }

  const open = (positions.data ?? []).filter((p) => !p.closed);
  const paid = sum(open.map((p) => p.paid));
  const toCollect = open.filter((p) => !p.daily && toBig(p.claimable) > 0n);
  const ready = sum(toCollect.map((p) => p.claimable));
  const views: View[] = (holdings.data?.series ?? []).flatMap((h) => {
    const out: View[] = [];
    if (toBig(h.longBalance) > 0n) out.push({ key: `${h.series}:long`, series: h.series, gpu: h.gpu, side: "long", q: h.longBalance, value: h.longValue });
    if (toBig(h.shortBalance) > 0n) out.push({ key: `${h.series}:short`, series: h.series, gpu: h.gpu, side: "short", q: h.shortBalance, value: h.shortValue });
    return out;
  });
  const worth = sum(views.map((v) => v.value));
  const waiting = (intents.data ?? []).filter((r) => r.state === "open");
  const agents = allowances.data ?? [];
  const history = activity.data ?? [];
  const seriesOf = (address: string) => series.data?.find((s) => s.address === address);
  const monthOf = (address: string) => seriesOf(address)?.monthLabel.split(" ")[0] ?? "";
  const refresh = () => invalidate("positions:", "intents:", "holdings:", "activity:", "agent:");
  const [oops, setOops] = useState(false);
  const act = async (a: Parameters<typeof api.mock.action>[0]) => {
    const res = await api.mock.action(a).catch(() => null);
    setOops(!res?.ok);
    refresh();
  };

  const tabs = (
    [
      { key: "holding", name: "Holding", n: open.length + views.length, show: true },
      { key: "waiting", name: "Waiting", n: waiting.length, show: waiting.length > 0 },
      { key: "agent", name: "Agent", n: agents.length, show: agents.length > 0 },
      { key: "history", name: "History", n: 0, show: history.length > 0 },
    ] as { key: Tab; name: string; n: number; show: boolean }[]
  ).filter((t) => t.show);
  const at = tabs.find((t) => t.key === tab) ? tab : "holding";

  /** How far through its month a market is: the picture each lock carries. */
  const Month = ({ address }: { address: string }) => {
    const s = seriesOf(address);
    if (!s) return <span className="hm-mo" />;
    const share = s.n ? Math.min(1, s.k / s.n) : 0;
    return (
      <span className="hm-mo">
        <span className="hm-mo-bar" aria-hidden="true">
          <i style={{ width: `${share * 100}%` }} />
        </span>
        <small>{s.status === "upcoming" ? `Starts ${day(s.startTs)}` : s.k >= s.n ? "Month over" : `Day ${s.k} of ${s.n}`}</small>
      </span>
    );
  };

  return (
    <div className="hm-page hm-place hm-mine">
      {head}

      <div className="hm-sums">
        <section className="hm-tile hm-sum">
          <p className="hm-sum-label">Paid to you so far</p>
          <p className="hm-sum-num tnum">{usd(paid)}</p>
          <p className="hm-sum-note">{many(open.length, "lock", "locks")}, paid out daily</p>
        </section>
        <section className="hm-tile hm-sum" data-live={toCollect.length ? "" : undefined}>
          <p className="hm-sum-label">To collect</p>
          <p className="hm-sum-num tnum">{usd(ready)}</p>
          {toCollect.length ? (
            <button
              type="button"
              className="pill hm-sum-go"
              data-kind="prime"
              onClick={async () => {
                for (const p of toCollect) await act({ type: "collect", owner: wallet, position: p.address });
              }}
            >
              Collect
            </button>
          ) : (
            <p className="hm-sum-note">Nothing waiting</p>
          )}
        </section>
        <section className="hm-tile hm-sum">
          <p className="hm-sum-label">Your views, if sold now</p>
          <p className="hm-sum-num tnum">{usd(worth)}</p>
          <p className="hm-sum-note">{views.length ? many(views.length, "view", "views") : "No views held"}</p>
        </section>
      </div>

      {oops ? (
        <p className="hm-mine-oops" role="status">
          That did not go through. Nothing changed.
        </p>
      ) : null}
      {tabs.length > 1 ? (
        <div className="hm-mine-tabs" role="tablist" aria-label="Yours">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={at === t.key} onClick={() => setTab(t.key)}>
              {t.name}
              {t.n ? <i className="tnum">{t.n}</i> : null}
            </button>
          ))}
        </div>
      ) : null}

      {at === "holding" ? (
        open.length || views.length ? (
          <ul className="hm-tile hm-held">
            {open.map((p) => (
              <li key={p.address}>
                <button type="button" className="hm-held-main" onClick={() => setLeaving(p)} aria-label={`${gpuLabel(p.gpu)} ${monthOf(p.series)}: sell back`}>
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
                  <Month address={p.series} />
                </button>
                {!p.daily && toBig(p.claimable) > 0n ? (
                  <button type="button" className="hm-src" onClick={() => void act({ type: "collect", owner: wallet, position: p.address })}>
                    Collect {usd(p.claimable)}
                  </button>
                ) : null}
                <span className="hm-held-val">
                  <b className="tnum">{usd(p.paid)}</b>
                  <small>paid so far</small>
                </span>
              </li>
            ))}
            {views.map((v) => (
              <li key={v.key}>
                <button type="button" className="hm-held-main" onClick={() => setLeaving(v)} aria-label={`${gpuLabel(v.gpu)} ${monthOf(v.series)}: sell`}>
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
                  <Month address={v.series} />
                </button>
                <span className="hm-held-val">
                  <b className="tnum">{usd(v.value)}</b>
                  <small>if sold now</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hm-tile hm-mine-empty">Nothing held yet. What you lock shows up here.</p>
        )
      ) : at === "waiting" ? (
        <ul className="hm-tile hm-held">
          {waiting.map((r) => (
            <li key={r.address}>
              <span className="hm-held-main">
                <i className="hm-mark hm-mark-ico" aria-hidden="true">
                  <KindIcon kind="if" />
                </i>
                <span className="hm-held-what">
                  <b>
                    If {gpuLabel(r.gpu)} goes {r.triggerKind} {usd(r.triggerValue)}
                  </b>
                  <small>
                    {r.side === "long" ? "Cost lock" : "Income lock"} · {gpuHours(r.q)} · ends {day(r.expiry)}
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
            <AgentCard key={a.address} a={a} onRevoke={() => void act({ type: "revokeAgentAllowance", owner: wallet, allowance: a.address })} />
          ))}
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
              </span>
            </li>
          ))}
        </ul>
      )}

      <Picker open={leaving !== null} onClose={() => setLeaving(null)} mode="sheet" label="Sell back" width={440}>
        {leaving ? (
          <SellBack
            what={leaving}
            month={monthOf(leaving.series)}
            wallet={wallet}
            onDone={() => {
              setLeaving(null);
              refresh();
            }}
          />
        ) : null}
      </Picker>
    </div>
  );
}
