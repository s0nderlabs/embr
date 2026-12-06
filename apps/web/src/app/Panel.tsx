import { type BookLevel, gpuHours, usd } from "@embr/client";
import { HOURS_MAX, HOURS_MIN, type Lock, monthWord, toNum } from "../chip/model";
import { Roll } from "../chip/Roll";
import "./panel.css";

/** The ticket: which way, which month, how many hours, what it costs. It drives the same order the sentence does. */
export function Ticket({ lock, onReview }: { lock: Lock; onReview: () => void }) {
  const up = lock.side === "long";
  const p = lock.preview;
  const setWay = (goUp: boolean, daily: boolean) => {
    if (daily) lock.setKind(goUp ? "cost" : "income");
    else {
      lock.setKind("view");
      lock.setLean(goUp ? "pricier" : "cheaper");
    }
  };
  return (
    <div className="pro-ticket">
      <div className="seg pro-way" role="tablist" aria-label="Which way" style={{ "--n": 2, "--i": up ? 0 : 1 } as React.CSSProperties}>
        <i className="seg-thumb" aria-hidden="true" />
        <button type="button" role="tab" aria-selected={up} onClick={() => setWay(true, lock.daily)}>
          Price goes up
        </button>
        <button type="button" role="tab" aria-selected={!up} onClick={() => setWay(false, lock.daily)}>
          Price goes down
        </button>
      </div>

      <div className="pro-field">
        <span>Month</span>
        <div className="pro-months">
          {lock.months.map((m) => (
            <button key={m.address} type="button" aria-pressed={m.address === lock.series?.address} onClick={() => lock.setSeries(m.address)}>
              {monthWord(m)}
            </button>
          ))}
        </div>
      </div>

      <div className="pro-field">
        <span>GPU-hours</span>
        <div className="pro-hours">
          <button type="button" aria-label="Fewer hours" onClick={() => lock.setHours(lock.hours - 10)} disabled={lock.hours <= HOURS_MIN}>
            −
          </button>
          <input
            className="tnum"
            inputMode="numeric"
            aria-label="GPU-hours"
            value={lock.hours}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/[^0-9]/g, ""));
              if (n >= HOURS_MIN) lock.setHours(n);
            }}
          />
          <button type="button" aria-label="More hours" onClick={() => lock.setHours(lock.hours + 10)} disabled={lock.hours >= HOURS_MAX}>
            +
          </button>
        </div>
      </div>

      <label className="pro-field pro-daily">
        <span>
          Pay out every day
          <small>{lock.daily ? "A lock: it pays you back daily" : "Held until you sell it"}</small>
        </span>
        <input type="checkbox" role="switch" checked={lock.daily} onChange={(e) => setWay(up, e.target.checked)} />
      </label>

      <dl className="pro-rows" data-busy={lock.settling || undefined}>
        <div>
          <dt>Price per hour</dt>
          <dd className="tnum">{p?.ok ? <Roll text={usd(p.avgPrice)} /> : "…"}</dd>
        </div>
        <div>
          <dt>You put in</dt>
          <dd className="tnum">{p?.ok ? <Roll text={usd(p.cost)} /> : "…"}</dd>
        </div>
        <div>
          <dt>Most you can lose</dt>
          <dd className="tnum">{p?.ok ? usd(p.maxLoss) : "…"}</dd>
        </div>
        <div>
          <dt>Best case</dt>
          <dd className="tnum">{p?.ok ? `+${usd(p.bestCase)}` : "…"}</dd>
        </div>
      </dl>
      {p && !p.ok ? <p className="pro-note">Only {Math.floor(toNum(p.maxFillable))} hours are on offer right now.</p> : null}

      <button type="button" className="pill pro-go" data-kind="prime" disabled={!lock.ready} onClick={onReview}>
        Review
      </button>
    </div>
  );
}

/**
  The same book laid on its side, for under the ticket: buyers on the left, sellers on the right, the best of each on top.
  Both bars grow out from the middle, so the two best prices face each other.
*/
export function BookSides({ asks, bids, spread, what }: { asks: BookLevel[]; bids: BookLevel[]; spread: string | null; what: string }) {
  const top = asks.slice(0, 6);
  const low = bids.slice(0, 6);
  const most = Math.max(1, ...[...top, ...low].map((l) => toNum(l.size)));
  const hours = (l: BookLevel) => gpuHours(l.size).replace(/\s*GPU-hours?/, "");
  // a bar always backs its whole price, and the longest stops short of the hours beside it
  const bar = (l: BookLevel) => <i style={{ "--f": (toNum(l.size) / most).toFixed(3) } as React.CSSProperties} aria-hidden="true" />;
  return (
    <section className="pro-book pro-book-sides" aria-label={`Order book, ${what}`}>
      <header>
        <h2>Order book</h2>
        <small className="tnum">{spread ? `${usd(spread)} apart` : "No offers yet"}</small>
      </header>
      <p className="book-cols" aria-hidden="true">
        <span>GPU-hours</span>
        <span>Bid</span>
        <span>Ask</span>
        <span>GPU-hours</span>
      </p>
      <div className="book-sides">
        <ul data-side="bid" aria-label="Bids, best first">
          {low.map((l, i) => (
            <li key={i}>
              {bar(l)}
              <span className="tnum">{hours(l)}</span>
              <span className="tnum">{usd(l.price)}</span>
            </li>
          ))}
        </ul>
        <ul data-side="ask" aria-label="Asks, best first">
          {top.map((l, i) => (
            <li key={i}>
              {bar(l)}
              <span className="tnum">{usd(l.price)}</span>
              <span className="tnum">{hours(l)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
