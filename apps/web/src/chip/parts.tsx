/* Small pieces every direction uses as they are. */
import { useState } from "react";
import { type CloudRead, type ConfigResponse, type GpuId, type IndexToday, gpuLabel, usd } from "@embr/client";
import { type Lock, ownPrice, RANGES, type RangeKey, toNum } from "./model";
import { Roll } from "./Roll";
import { reveal, type ThemeChoice, useStage } from "../lib/stage";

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

const NEXT: Record<ThemeChoice, ThemeChoice> = { system: "light", light: "dark", dark: "glass", glass: "light" };
const THEME_WORD: Record<ThemeChoice, string> = { system: "Follows your device", light: "Light", dark: "Dark", glass: "Glass" };

/**
 * One disc, three modes: Light, Dark, Glass (his idea, Dec 7). Following the device is where a
 * first visit starts; it can only mean light or dark, so it is not a stop on the button.
 */
export function ThemeDisc() {
  const { theme } = useStage();
  return (
    <button type="button" className="disc theme-disc" data-theme-choice={theme} aria-label={`Theme: ${THEME_WORD[theme]}. Tap to change.`} title={THEME_WORD[theme]}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        reveal({ theme: NEXT[theme] }, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
    >
      <svg className="td-sun" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4.4" />
        <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.35 5.35l1.55 1.55M17.1 17.1l1.55 1.55M5.35 18.65 6.9 17.1M17.1 6.9l1.55-1.55" />
      </svg>
      <svg className="td-moon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M19.6 14.6A8 8 0 0 1 9.4 4.4a8 8 0 1 0 10.2 10.2Z" />
      </svg>
      {/* glass: two panes, the front one catching light at its corner */}
      <svg className="td-glass" viewBox="0 0 24 24" aria-hidden="true">
        <rect className="is-back" x="9" y="3.6" width="11.4" height="11.4" rx="3.2" />
        <rect x="3.6" y="9" width="11.4" height="11.4" rx="3.2" />
        <path d="M6.6 14.2v-.6a1.6 1.6 0 0 1 1.6-1.6h.6" />
      </svg>
      <svg className="td-auto" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="7.6" />
        <path className="is-solid" d="M12 4.4a7.6 7.6 0 0 1 0 15.2Z" />
      </svg>
    </button>
  );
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
          <a className="wp-ev" href={today.evidenceUrl} target="_blank" rel="noreferrer">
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
