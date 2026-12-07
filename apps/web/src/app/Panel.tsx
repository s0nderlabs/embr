import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type BookLevel, floorTo, gpuHours, parseUsd, TICK, usd } from "@embr/client";
import { canReview, HOURS_MAX, HOURS_MIN, type Lock, monthWord, rateOf, setAside, toNum, meetsBest } from "../chip/model";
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

      <CapField lock={lock} />

      <label className="pro-field pro-daily">
        <span>
          Pay out every day
          <small>{lock.rests ? "Not for an order that waits" : lock.daily ? "A lock: it pays you back daily" : "Held until you sell it"}</small>
        </span>
        <input type="checkbox" role="switch" checked={lock.daily && !lock.rests} disabled={lock.rests} onChange={(e) => setWay(up, e.target.checked)} />
      </label>

      {lock.rests && lock.cap ? (
        // too low to fill now, on a market that takes waiting orders: the ticket becomes a limit order
        <>
          <dl className="pro-rows">
            <div>
              <dt>Your price per hour</dt>
              <dd className="tnum">
                <Roll text={usd(lock.cap)} />
              </dd>
            </div>
            <div>
              <dt>Set aside, at most</dt>
              <dd className="tnum">
                <Roll text={usd(setAside(lock.cap, lock.q))} />
              </dd>
            </div>
          </dl>
          <p className="pro-note" data-calm="" role="status">
            {meetsBest(lock)
              ? "Sellers offer some of these hours at your price: those are bought at once, and the rest waits in the book. What fills lands in Yours as hours you can sell."
              : "Nobody sells this low right now, so the order waits in the book. What fills lands in Yours as hours you can sell."}
          </p>
        </>
      ) : (
        <>
          <dl className="pro-rows" data-busy={lock.settling || undefined}>
            <div>
              <dt>{up ? "Price per hour" : "Down-side price per hour"}</dt>
              <dd className="tnum">{p?.ok ? <Roll text={usd(p.avgPrice)} /> : "…"}</dd>
            </div>
            {up ? null : (
              // the down side pays the cap minus the average: this is the level that matters on the chart
              <div>
                <dt>{lock.daily ? "Income rate you lock" : "You gain below"}</dt>
                <dd className="tnum">{p?.ok ? <Roll text={usd(rateOf("short", p.avgPrice, lock.series) ?? "0")} /> : "…"}</dd>
              </div>
            )}
            <div>
              <dt>You put in</dt>
              <dd className="tnum">{p?.ok ? <Roll text={usd(p.cost)} /> : "…"}</dd>
            </div>
            <div>
              <dt>Most you can lose</dt>
              <dd className="tnum">{p?.ok ? `\u2212${usd(p.maxLoss)}` : "…"}</dd>
            </div>
            <div>
              <dt>Best case</dt>
              <dd className="tnum">{p?.ok ? `+${usd(p.bestCase)}` : "…"}</dd>
            </div>
          </dl>
          {p && !p.ok ? <p className="pro-note">Only {Math.floor(toNum(p.maxFillable))} hours are on offer right now.</p> : null}
          {lock.capBlocks && p?.ok ? (
            <p className="pro-note" role="status">
              Would not fill now: {lock.hours} hours need up to {usd(p.worstPrice)}.
            </p>
          ) : null}
        </>
      )}

      <button type="button" className="pill pro-go" data-kind="prime" disabled={!canReview(lock, true)} onClick={onReview}>
        {lock.rests ? "Review order" : "Review"}
      </button>
    </div>
  );
}

/** Typed dollars to a price on the cent grid (the client's own exact parser, no floats), or null when it is not a price. */
function micro(raw: string): string | null {
  try {
    const m = floorTo(parseUsd(raw), TICK);
    return BigInt(m) >= TICK ? m : null;
  } catch {
    return null;
  }
}
const dollars = (m: string) => (Number(BigInt(m) / TICK) / 100).toFixed(2);

/**
 * "Pay at most": a ceiling on the price per hour (his ask, Dec 7, after "is this unchoosable?").
 * It is not an order that waits: the engine buys all the hours at or under the ceiling right now,
 * or none of them. Empty means "what is on offer", which is what the sentence always does.
 */
function CapField({ lock }: { lock: Lock }) {
  const p = lock.preview;
  const [text, setText] = useState(lock.cap ? dollars(lock.cap) : "");
  // the ceiling can be dropped from outside (another month, another chip): the field follows
  // (a half-typed figure such as "0" also means "no ceiling yet": that text is the person's, leave it)
  // and it can be set from outside (a price pressed in the order book): the field shows that price
  useEffect(() => {
    const cap = lock.cap;
    if (cap === null) setText((t) => (micro(t) === null ? t : ""));
    else setText((t) => (micro(t) === cap ? t : dollars(cap)));
  }, [lock.cap]);
  const set = (m: string | null) => {
    lock.setCap(m);
    setText(m ? dollars(m) : "");
  };
  // the arrows start from the dearest price these hours need today, a cent at a time
  const from = lock.cap ?? (p?.ok ? p.worstPrice : null);
  const step = (cents: bigint) => {
    if (!from) return;
    const next = BigInt(from) + cents * TICK;
    if (next >= TICK) set(next.toString());
  };
  return (
    <div className="pro-field pro-cap" data-on={lock.cap !== null || undefined} data-blocks={(lock.capBlocks && !lock.rests) || undefined} data-rests={lock.rests || undefined}>
      <span>
        Pay at most
        <small>{lock.cap === null ? "Any price on offer" : lock.rests ? (meetsBest(lock) ? "Some now, the rest waits" : "Waits in the order book") : lock.capBlocks ? "Too low for these hours" : "All of it, or nothing"}</small>
      </span>
      <div className="pro-hours pro-price">
        <button type="button" aria-label="A cent less" onClick={() => step(-1n)} disabled={!from}>
          −
        </button>
        <label>
          <i aria-hidden="true">$</i>
          <input
            className="tnum"
            inputMode="decimal"
            aria-label="Most you will pay per hour, in dollars"
            placeholder="Any"
            value={text}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^0-9.]/g, "");
              setText(raw);
              lock.setCap(raw === "" ? null : micro(raw));
            }}
            onBlur={() => setText(lock.cap ? dollars(lock.cap) : "")}
          />
        </label>
        <button type="button" aria-label="A cent more" onClick={() => step(1n)} disabled={!from}>
          +
        </button>
      </div>
    </div>
  );
}

/**
  The same book laid on its side, for under the ticket: buyers on the left, sellers on the right, the best of each on top.
  Both bars grow out from the middle, so the two best prices face each other.
*/
export function BookSides({
  asks,
  bids,
  spread,
  what,
  onPrice,
  canWait,
}: {
  asks: BookLevel[];
  bids: BookLevel[];
  spread: string | null;
  what: string;
  onPrice: (price: string) => void;
  /** this market takes an order that waits: only then is a buyer's price one you can take */
  canWait: boolean;
}) {
  const top = asks.slice(0, 6);
  const low = bids.slice(0, 6);
  const most = Math.max(1, ...[...top, ...low].map((l) => toNum(l.size)));
  const hours = (l: BookLevel) => gpuHours(l.size).replace(/\s*GPU-hours?/, "");
  // How many rows the box has room for. The rest are still laid out (in a column the box does not
  // draw, see .book-sides ul), so they are switched off here: not reachable by Tab, not read out.
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(6);
  const measure = useCallback(() => {
    const el = box.current;
    const rowH = el?.querySelector("li")?.offsetHeight;
    if (el && rowH) setFit(Math.floor((el.clientHeight + 1) / rowH));
  }, []);
  // on every draw (rows arrive, a note opens in the ticket above) and whenever the box is resized
  useLayoutEffect(measure);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [measure]);
  // a bar always backs its whole price, and the longest stops short of the hours beside it
  const bar = (l: BookLevel) => <i style={{ "--f": (toNum(l.size) / most).toFixed(3) } as React.CSSProperties} aria-hidden="true" />;
  // A row is a price you can take (his ask, Dec 7): pressing it puts that price in "Pay at most".
  // A seller's price always is; a buyer's is below every seller, so it is one only where the order can wait.
  const row = (l: BookLevel, i: number, side: "bid" | "ask") => {
    const price = <span className="tnum">{usd(l.price)}</span>;
    const size = <span className="tnum">{hours(l)}</span>;
    const cells = (
      <>
        {bar(l)}
        {side === "bid" ? size : price}
        {side === "bid" ? price : size}
      </>
    );
    return (
      <li key={i} inert={i >= fit}>
        {side === "ask" || canWait ? (
          <button type="button" data-cur="Use" aria-label={`Pay at most ${usd(l.price)}: ${hours(l)} hours there`} onClick={() => onPrice(l.price)}>
            {cells}
          </button>
        ) : (
          <div>{cells}</div>
        )}
      </li>
    );
  };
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
      <div className="book-sides" ref={box}>
        <ul data-side="bid" aria-label="Bids, best first">
          {low.map((l, i) => row(l, i, "bid"))}
        </ul>
        <ul data-side="ask" aria-label="Asks, best first">
          {top.map((l, i) => row(l, i, "ask"))}
        </ul>
      </div>
    </section>
  );
}
