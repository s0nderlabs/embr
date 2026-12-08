/* Small pieces every direction uses as they are. */
import { useState } from "react";
import { type CloudRead, type ConfigResponse, type GpuId, type IndexToday, gpuLabel, usd } from "@embr/client";
import { type Lock, ownPrice, RANGES, type RangeKey, toNum } from "./model";
import { evidencePage } from "../evidence/where";
import { Roll } from "./Roll";
export { ThemeDisc } from "./ThemeDisc";

/** A few choices side by side, one chosen: the sliding pill and its tab roles live here once. */
export function Seg<T extends string | number>({ label, of, value, onValue, say = String }: { label: string; of: readonly T[]; value: T; onValue: (v: T) => void; say?: (v: T) => string }) {
  return (
    <div className="seg seg-quiet" role="tablist" aria-label={label} style={{ "--n": of.length, "--i": Math.max(0, of.indexOf(value)) } as React.CSSProperties}>
      <i className="seg-thumb" aria-hidden="true" />
      {of.map((v) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} onClick={() => onValue(v)}>
          {say(v)}
        </button>
      ))}
    </div>
  );
}

export function RangeTabs({ range, onRange }: { range: RangeKey; onRange: (r: RangeKey) => void }) {
  return <Seg label="Range" of={RANGES.map((r) => r.key)} value={range} onValue={onRange} />;
}

/**
 * Why the price is what it is, as one small panel (the new layout): the number, then every cloud
 * as a bar on one shared scale with the middle marked across them, cheapest first. The credit for
 * who posted it is a small mark beside the evidence link; its required words open on a tap.
 */
export function WhyPrice({ today, config, gpu }: { today: IndexToday | undefined; config: ConfigResponse | undefined; gpu: GpuId }) {
  const [said, setSaid] = useState(false);
  if (!today) return null;
  const priced = today.clouds.filter((c): c is CloudRead & { price: string } => c.price !== null);
  const sorted = [...priced].sort((a, b) => toNum(a.price) - toNum(b.price));
  const hi = Math.max(...sorted.map((c) => toNum(c.price)), toNum(today.value));
  const pct = (v: number) => `${((v / hi) * 100).toFixed(1)}%`;
  const mid = (toNum(today.value) / hi).toFixed(4);
  const cre = today.writer !== "standby";
  return (
    <div className="wp">
      <header className="wp-head">
        <p className="wp-label">{gpuLabel(gpu)}, an hour today</p>
        <p className="wp-num tnum">{usd(today.value)}</p>
        <p className="wp-sub">The middle of what {today.n} clouds post.</p>
      </header>
      <ul className="wp-list" style={{ "--mid": mid } as React.CSSProperties}>
        {sorted.map((c) => (
          <li key={c.cloud} data-beside={c.state === "beside" || undefined} data-mid={c.state !== "beside" && c.price === today.value ? "" : undefined}>
            <span className="wp-name">
              <a href={c.url} target="_blank" rel="noreferrer">
                {c.label}
              </a>
              {c.state === "beside" ? <small>not counted</small> : c.state !== "ok" ? <small>{c.state}</small> : null}
            </span>
            <span className="wp-bar" aria-hidden="true">
              <i style={{ width: pct(toNum(c.price)) }} />
            </span>
            <b className="tnum">{usd(c.price)}</b>
          </li>
        ))}
      </ul>
      {config ? (
        <footer className="wp-foot">
          <button type="button" className="wp-by" aria-expanded={said} aria-label={cre ? config.cre.line : config.cre.standby} title={cre ? config.cre.tooltip : config.cre.standby} onClick={() => setSaid((v) => !v)}>
            {cre ? (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1.6 13.5 4.8v6.4L8 14.4 2.5 11.2V4.8Z" />
              </svg>
            ) : (
              <i aria-hidden="true" />
            )}
            Posted daily
          </button>
          {/* the day's evidence read out on a page of ours (the raw file is one tap from there); an
              address that is not a day's file is opened as it is */}
          <a className="wp-ev" href={evidencePage(today.evidenceUrl)} target="_blank" rel="noreferrer">
            Evidence
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M4 8l4-4M4.6 4H8v3.4" />
            </svg>
          </a>
          {said ? <p className="wp-said">{cre ? config.cre.line : config.cre.standby}</p> : null}
        </footer>
      ) : null}
    </div>
  );
}

/** What the sentence costs, said in one line and two facts. The words follow the kind of sentence. */
export function Outcome({ lock }: { lock: Lock }) {
  // nothing is "paid back" (what comes back is each day's price, not your own money returned),
  // and a rule that waits says when its money comes home
  if (lock.kind === "if") {
    const w = lock.waiting;
    if (!w) return <div className="out" aria-busy="true" />;
    return (
      <div className="out">
        <p className="out-line">
          {w.ok ? (
            <>
              You set aside{" "}
              <b>
                <Roll text={usd(w.escrowUsd)} />
              </b>
              . Back if not used in 30 days.
            </>
          ) : (
            "This rule cannot be set right now."
          )}
        </p>
      </div>
    );
  }
  const p = lock.preview;
  // a price of your own that these hours cannot be had at yet: a lock waits for it and then locks,
  // a view rests in the order book, and where nothing can wait the price simply cannot be had
  const own = ownPrice(lock, false);
  if (own) {
    return (
      <div className="out">
        <p className="out-line">
          {own.is === "low" ? (
            <>
              Too low: these hours need up to <b>{usd(own.need)}</b>.
            </>
          ) : (
            <>
              You set aside{own.is === "hold" ? " " : " at most "}
              <b>
                <Roll text={usd(own.aside)} />
              </b>
              {own.is === "hold" ? ". It locks when sellers offer your price." : ". It waits in the order book."}
            </>
          )}
        </p>
      </div>
    );
  }
  if (!p) return <div className="out" aria-busy="true" />;
  if (!p.ok) {
    return (
      <div className="out">
        <p className="out-line">
          Only <b>{Math.floor(toNum(p.maxFillable))} hours</b> are on offer right now.
        </p>
      </div>
    );
  }
  return (
    <div className="out">
      <p className="out-line">
        You put in{" "}
        <b>
          <Roll text={usd(p.cost)} />
        </b>
        {lock.kind === "view" ? ". Sell any time." : ", paid out daily."}
      </p>
    </div>
  );
}
