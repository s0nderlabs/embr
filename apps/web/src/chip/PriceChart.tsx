import { type PointerEvent as RPointerEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import type { HistoryPoint } from "@embr/client";
import { toNum } from "./model";

/** Where everything in the plot sits, for a look that wants to draw its own layer over or under the line. */
export interface PlotGeo {
  width: number;
  height: number;
  /** number of days drawn */
  n: number;
  /** width of one day */
  col: number;
  /** left edge of each day */
  xs: number[];
  /** the price of each day, as a y */
  ys: number[];
  /** the line, as path data */
  d: string;
  /** the area under the line, as path data */
  area: string;
  /** x where today ends and the time still to come begins */
  end: number;
  floor: number;
  levelY: number | null;
  /** the prices themselves, and the y of any price, for a look that labels its own scale */
  values: number[];
  lo: number;
  hi: number;
  top: number;
  y: (v: number) => number;
  /** the line again with square corners, for a look that draws it as a plot or in pixels */
  square: string;
}

interface Props {
  points: HistoryPoint[];
  /** Index being read by the finger, or null. The parent owns it so the big price can follow. */
  scrub: number | null;
  onScrub: (i: number | null) => void;
  height?: number;
  /** Side padding inside the plot. 0 lets the line run edge to edge. */
  inset?: number;
  /** A dashed level with a small handle, e.g. the price being locked. */
  level?: { value: number; label: string } | null;
  /**
   * The time still to come, drawn to the right of today: the part above the level and the part
   * below it, each with one line of words. Needs `level`.
   */
  ahead?: { above: string; below: string; end: string; good: "above" | "below" } | null;
  /** A word for where the line begins (the first day drawn), set under its left end. */
  from?: string;
  /** Shows the one-mark-per-day row under the plot. */
  marks?: boolean;
  /** Changes when the data set changes shape (chip or range), to replay the draw-in. */
  drawKey: string;
  /** Lets the fill under the line thin out towards today, so it has no hard right edge. */
  soft?: boolean;
  /** A layer of a look's own, drawn behind the line (a dithered fill, engraving lines, a grid). */
  under?: (g: PlotGeo) => ReactNode;
  /** A layer of a look's own, drawn over the line (callouts, rulers). It never takes the pointer. */
  over?: (g: PlotGeo) => ReactNode;
}

const TOP = 26;
const BOTTOM = 14;
const MARKS_H = 34;
/** How much of the width the time still to come takes, when it is drawn. */
const AHEAD = 0.36;

/**
 * The price as a step line: one flat step per day, because the price is posted once a day and
 * holds until the next post. No axis, no grid, no legend. You read it by touching it.
 */
export function PriceChart({ points, scrub, onScrub, height = 220, inset = 0, level, ahead, from, marks = true, drawKey, soft = false, under, over }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const uid = useId().replace(/:/g, "");
  const calm = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const n = points.length;
    if (!n || !width) return null;
    const values = points.map((p) => toNum(p.value));
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (level) {
      lo = Math.min(lo, level.value);
      hi = Math.max(hi, level.value);
    }
    const span = Math.max(hi - lo, 0.06);
    lo -= span * 0.22;
    hi += span * 0.2;
    const plotH = height - TOP - BOTTOM;
    // On a phone the time ahead needs more of the width to hold its words.
    const past = ahead && level ? width * (1 - (width < 520 ? 0.44 : AHEAD)) : width;
    const col = (past - inset * 2) / n;
    const y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * plotH;
    const xs = values.map((_, i) => inset + i * col);
    const ys = values.map(y);

    // Rounded steps: a flat run per day, joined by a short curved riser.
    let d = "";
    for (let i = 0; i < n; i++) {
      const x0 = xs[i]!;
      const x1 = x0 + col;
      const yi = ys[i]!;
      if (i === 0) d += `M${x0.toFixed(2)},${yi.toFixed(2)}`;
      const next = ys[i + 1];
      if (next === undefined) {
        d += `H${x1.toFixed(2)}`;
        break;
      }
      const dy = next - yi;
      const r = Math.min(3, col / 3, Math.abs(dy) / 2);
      if (r < 0.4) {
        d += `H${x1.toFixed(2)}`;
        continue;
      }
      const s = Math.sign(dy);
      d += `H${(x1 - r).toFixed(2)}Q${x1.toFixed(2)},${yi.toFixed(2)} ${x1.toFixed(2)},${(yi + s * r).toFixed(2)}`;
      d += `V${(next - s * r).toFixed(2)}Q${x1.toFixed(2)},${next.toFixed(2)} ${(x1 + r).toFixed(2)},${next.toFixed(2)}`;
    }
    const end = inset + n * col;
    const floor = height - 2;
    let square = `M${xs[0]!.toFixed(2)},${ys[0]!.toFixed(2)}`;
    for (let i = 0; i < n; i++) square += `${i ? `V${ys[i]!.toFixed(2)}` : ""}H${(xs[i]! + col).toFixed(2)}`;
    const area = `${d}L${end.toFixed(2)},${floor}L${inset.toFixed(2)},${floor}Z`;
    return { width, height, n, col, xs, ys, d, area, end, floor, levelY: level ? y(level.value) : null, values, lo, hi, top: TOP, y, square };
  }, [points, width, height, inset, level, ahead]);

  const total = height + (marks ? MARKS_H : 0);

  function indexAt(e: RPointerEvent<SVGRectElement>): number | null {
    if (!geo || !wrap.current) return null;
    // under a zoomed ancestor the pointer and the box are in screen pixels, the plot in its own
    const r = wrap.current.getBoundingClientRect();
    const x = (e.clientX - r.left) * (r.width ? width / r.width : 1);
    return Math.max(0, Math.min(geo.n - 1, Math.floor((x - inset) / geo.col)));
  }

  const last = geo ? geo.n - 1 : 0;
  const at = scrub ?? last;
  const cx = geo ? geo.xs[at]! + geo.col / 2 : 0;
  const cy = geo ? geo.ys[at]! : 0;
  const reading = scrub !== null;
  const dotR = geo ? Math.max(1.6, Math.min(3.2, geo.col * 0.16)) : 2;

  return (
    <div ref={wrap} className="pc" data-reading={reading || undefined} style={{ height: total }}>
      {geo && under ? <div className="pc-under">{under(geo)}</div> : null}
      {geo && geo.levelY !== null && level ? (
        <span className="pc-level-tag" style={{ top: geo.levelY }}>
          {level.label}
        </span>
      ) : null}
      {geo && from && !reading ? (
        <span className="pc-ahead-end pc-from" style={{ top: height + 4 }}>
          {from}
        </span>
      ) : null}
      {geo && geo.levelY !== null && ahead ? (
        <>
          {ahead.above ? (
            <span className="pc-ahead-word is-above" data-good={ahead.good === "above" || undefined} style={{ left: geo.end + 14, top: geo.levelY }}>
              {ahead.above}
            </span>
          ) : null}
          {ahead.below ? (
            <span className="pc-ahead-word" data-good={ahead.good === "below" || undefined} style={{ left: geo.end + 14, top: geo.levelY + 20 }}>
              {ahead.below}
            </span>
          ) : null}
          <span className="pc-ahead-end" style={{ top: height + 4 }}>
            {ahead.end}
          </span>
        </>
      ) : null}
      {geo ? (
        <svg key={drawKey} width={width} height={total} viewBox={`0 0 ${width} ${total}`} role="img" aria-label="Daily price">
          <defs>
            <linearGradient id={`f${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--ember)" stopOpacity="0.2" />
              <stop offset="1" stopColor="var(--ember)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`l${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="var(--ember-deep)" />
              <stop offset="1" stopColor="var(--ember)" />
            </linearGradient>
            {/* everything left of the finger stays bright, everything after it rests */}
            <clipPath id={`a${uid}`}>
              <rect x="0" y="0" width={reading ? cx : width} height={total} />
            </clipPath>
            <clipPath id={`b${uid}`}>
              <rect x={reading ? cx : width} y="0" width={width} height={total} />
            </clipPath>
            {soft ? (
              <>
                <linearGradient id={`sg${uid}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={geo.end} y2="0">
                  <stop offset="0.55" stopColor="#fff" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </linearGradient>
                <mask id={`sm${uid}`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={total}>
                  <rect x="0" y="0" width={width} height={total} fill={`url(#sg${uid})`} />
                </mask>
              </>
            ) : null}
            <clipPath id={`w${uid}`}>
              <rect className="pc-wipe" x="0" y="0" width={width} height={total} />
            </clipPath>
          </defs>

          <g clipPath={`url(#w${uid})`}>
            <path className="pc-area" d={geo.area} fill={`url(#f${uid})`} mask={soft ? `url(#sm${uid})` : undefined} />
            <g clipPath={`url(#b${uid})`} className="pc-after">
              <path d={geo.d} className="pc-line" stroke={`url(#l${uid})`} />
            </g>
            <g clipPath={`url(#a${uid})`}>
              <path d={geo.d} className="pc-line" stroke={`url(#l${uid})`} />
            </g>
          </g>

          {geo.levelY !== null && ahead ? (
            <g className="pc-ahead">
              <rect className={ahead.good === "above" ? "is-good" : "is-rest"} x={geo.end} y={8} width={width - geo.end} height={Math.max(0, geo.levelY - 8)} rx="14" />
              <rect className={ahead.good === "below" ? "is-good" : "is-rest"} x={geo.end} y={geo.levelY} width={width - geo.end} height={Math.max(0, geo.floor - geo.levelY)} rx="14" />
            </g>
          ) : null}

          {geo.levelY !== null && level ? (
            <g className="pc-level">
              <line x1={inset} x2={ahead ? width : geo.end} y1={geo.levelY} y2={geo.levelY} />
            </g>
          ) : null}

          {/* a dot per day, on the line */}
          {geo.n <= 14
            ? geo.xs.map((x, i) =>
                i === last ? null : (
                  <circle
                    key={i}
                    className="pc-dot"
                    cx={x + geo.col / 2}
                    cy={geo.ys[i]}
                    r={dotR}
                    style={{ animationDelay: `${120 + i * 16}ms`, opacity: reading && i > at ? 0.3 : undefined }}
                  />
                ),
              )
            : null}

          {/* today: the live coal */}
          <g className="pc-today" style={{ opacity: reading && at !== last ? 0.35 : 1 }}>
            <circle className="pc-halo" cx={geo.xs[last]! + geo.col / 2} cy={geo.ys[last]} r="7">
              {calm ? null : (
                <>
                  <animate attributeName="r" values="6;22;22" keyTimes="0;0.7;1" dur="2.6s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.4;0;0" keyTimes="0;0.7;1" dur="2.6s" repeatCount="indefinite" />
                </>
              )}
            </circle>
            <circle className="pc-now" cx={geo.xs[last]! + geo.col / 2} cy={geo.ys[last]} r="5.5" />
          </g>

          {reading ? (
            <g className="pc-read">
              <line x1={cx} x2={cx} y1={TOP - 12} y2={height + (marks ? 8 : 0)} />
              <circle cx={cx} cy={cy} r="6.5" />
            </g>
          ) : null}

          {marks ? (
            <g className="pc-marks">
              {geo.xs.map((x, i) => {
                const p = points[i]!;
                const mx = x + geo.col / 2;
                const my = height + 14;
                const r = Math.max(2, Math.min(4.5, geo.col * 0.2));
                const active = reading ? i === at : i === last;
                return p.seeded ? (
                  <circle key={i} className="pc-mark is-seeded" data-on={active || undefined} cx={mx} cy={my} r={r - 0.6} />
                ) : (
                  <circle key={i} className="pc-mark" data-on={active || undefined} cx={mx} cy={my} r={r} />
                );
              })}
            </g>
          ) : null}

          <rect
            className="pc-hit"
            x="0"
            y="0"
            width={width}
            height={total}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              onScrub(indexAt(e));
            }}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse" || e.buttons > 0) onScrub(indexAt(e));
            }}
            onPointerUp={(e) => {
              if (e.pointerType !== "mouse") onScrub(null);
            }}
            onPointerLeave={() => onScrub(null)}
            onPointerCancel={() => onScrub(null)}
          />
        </svg>
      ) : null}
      {geo && over ? <div className="pc-over">{over(geo)}</div> : null}
    </div>
  );
}
