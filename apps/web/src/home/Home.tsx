import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type GpuId, type PositionItem, dayLabel, gpuLabel, toBig, realGpuOf, usd } from "@embr/client";
import { Coin, labLogo } from "../brand/Coin";
import { TopMark } from "../brand/EmbrLogo";
import { BookSides, Ticket } from "../app/Panel";
import { KindIcon, KindMenu } from "../chip/KindMenu";
import { KINDS, type ChipData, type Kind, type Lock, RANGES, type RangeKey, monthWord, moveOver, toNum, rateOf, canReview, ownPrice } from "../chip/model";
import { RangeTabs, ThemeDisc, WhyPrice } from "../chip/parts";
import { SoundDisc } from "../chip/SoundDisc";
import { Picker } from "../chip/Picker";
import { PriceChart } from "../chip/PriceChart";
import { Roll } from "../chip/Roll";
import { Sentence } from "../chip/Sentence";
import { api, useQuery } from "../lib/data";
import { labsOn, useLabs } from "../lib/learn";
import { type Panel, setStage, useStage } from "../lib/stage";
import { YoursPage } from "./YoursPage";
import { Balance } from "../shell/Shell";
import { DocsIcon, FastIcon, NavIcon, OutArrow } from "../shell/NavIcon";
import { LabsPage, NewsPage } from "./Places";
import { pixelReveal } from "../fx/pixel-reveal";
import { openGuide } from "../guide/Guide";
import { cue } from "../fx/sound";
import "./home.css";

/*
  Home: embr laid out the way a good app is, not a window with three columns of lists.

  What was learned from lsa's runner app (Dec 6) and is followed here:
    one thing leads   every page opens on ONE large thing with air round it
    the picture is    the subject itself: here the chip's own price, day by day. Nothing is
    the subject       brought in from outside to decorate
    a few large       under it, on an even grid, each with one job and its own inner layout
    tiles
    the whole         no window inside a canvas, no bare sides: the ground runs edge to edge and a
    window            large screen enlarges the app instead of leaving it small in the middle
    a quiet rail      no surface of its own, no line: a mark, the places, one shape that slides

  Three builds of the one main page, on the lab's switch, to pick from by seeing:
    tiles   the price leads, alone in the middle; the sentence and the month are two tiles
    band    the price and the sentence side by side; the month is one wide line under both
    words   the sentence leads; the price is a small line above it
*/

export interface HomeProps {
  gpu: GpuId;
  gpus: GpuId[];
  onGpu: (g: GpuId) => void;
  data: ChipData;
  lock: Lock;
  onReview: () => void;
  wallet: string | null;
}

const real = realGpuOf;
const whole = (x: string) => `$${Math.round(toNum(x)).toLocaleString("en-US")}`;
const Arrow = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M4.5 10h11M11 5.5l4.5 4.5-4.5 4.5" />
  </svg>
);
const Caret = () => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M2.5 4.5 6 8l3.5-3.5" />
  </svg>
);

/** The mark, alone in the top corner. */
function Brand() {
  return (
    <div className="hm-brand">
      <button type="button" className="hm-brand-home" aria-label="embr. The price" onClick={() => setStage({ panel: "chart" })}>
        <TopMark />
      </button>
      {/* devnet and test dollars: said once, beside the name; it opens the guide, which says the rest */}
      <button type="button" className="hm-beta" aria-label="Beta. What is embr, and a tour" data-cur="About" onClick={openGuide}>
        beta
      </button>
    </div>
  );
}

type Place = "price" | "labs" | "news" | "yours";
const PLACES: Place[] = ["price", "labs", "news", "yours"];
const PLACE_TIP: Record<Exclude<Place, "price">, string> = { labs: "Who runs on what", news: "News", yours: "Yours" };
/** One word under each place on a phone's dock, where there is no pointer to rest on it for its name. */
/** The word under the dock's first mark on a phone: what the sentence does. */
const KIND_WORD: Record<Kind, string> = { cost: "Lock", income: "Lock", if: "Rule", view: "Trade" };
const PLACE_WORD: Record<Exclude<Place, "price">, string> = { labs: "Labs", news: "News", yours: "Yours" };

/**
 * The places, as one small glass capsule at the foot of the window (after hunch's dock). The
 * first place is the sentence itself; on it, the same button opens what the sentence can do.
 */
function Dock({
  page,
  places,
  ready,
  kind,
  tip,
  open,
  onKind,
  go,
}: {
  page: Place;
  places: Place[];
  ready: number;
  kind: Kind;
  tip: string;
  open: boolean;
  onKind: (el: HTMLElement) => void;
  /** the Review button, when it lives here: on every place (the sheet it opens says the sentence again), folded away in Pro, whose ticket has its own */
  /** `order`: what is being reviewed is an order that waits, not a lock */
  go?: { on: boolean; ready: boolean; order: boolean; onReview: () => void };
}) {
  const i = Math.max(0, places.indexOf(page));
  // something was just locked: the way to Yours answers once, so you know where it went
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    let timer = 0;
    const on = () => {
      setLanded(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setLanded(false), 1700);
    };
    window.addEventListener("embr:landed", on);
    return () => {
      window.removeEventListener("embr:landed", on);
      window.clearTimeout(timer);
    };
  }, []);
  // the first place is 66 wide, the rest 52, 6 apart
  // (a phone lays the places and the docs link out as equal parts with a word under each: there the
  // highlight goes by `--i`, and is one of `--n` parts wide)
  const at = { "--x": `${i === 0 ? 0 : 72 + (i - 1) * 58}px`, "--w": i === 0 ? "66px" : "52px", "--i": i, "--n": places.length + 1 } as React.CSSProperties;
  return (
    <nav className="hm-dock" aria-label="embr" data-on={page} style={at}>
      <i className="hm-dock-thumb" aria-hidden="true" />
      <button
        type="button"
        className="hm-dock-item hm-dock-main"
        data-tip={page === "price" ? tip : "The price"}
        aria-label={page === "price" ? `${tip}. Choose what the sentence does` : "The price"}
        aria-current={page === "price" ? "page" : undefined}
        aria-expanded={page === "price" ? open : undefined}
        onClick={(e) => (page === "price" ? onKind(e.currentTarget) : setStage({ panel: "chart" }))}
      >
        <KindIcon kind={kind} />
        <Caret />
        <span className="hm-dock-word">{KIND_WORD[kind]}</span>
      </button>
      {places.slice(1).map((pl) => {
        const name = pl as Exclude<Place, "price">;
        return (
          <button key={pl} type="button" className="hm-dock-item" data-tip={PLACE_TIP[name]} aria-label={PLACE_TIP[name]} aria-current={page === pl ? "page" : undefined} data-landed={(pl === "yours" && landed) || undefined} onClick={() => setStage({ panel: name as Panel })}>
            <NavIcon name={name} />
            <span className="hm-dock-word">{PLACE_WORD[name]}</span>
            {pl === "yours" && ready ? <i className="hm-nav-dot" aria-label={`${ready} to collect`} /> : null}
          </button>
        );
      })}
      {/* The docs (his word, Dec 8: not beside the beta tag; in the dock, on a phone too). Not a place
          of this window but a page of their own, so the last item is a link that leaves, marked with
          the small arrow the Evidence link has, and it never holds the thumb. */}
      <a className="hm-dock-item hm-dock-out" href="/docs" target="_blank" rel="noopener" data-tip="Docs" aria-label="Docs, in a new tab">
        <DocsIcon />
        <OutArrow className="hm-dock-out-arrow" />
        <span className="hm-dock-word">Docs</span>
      </a>
      {go ? (
        <div className="hm-dock-go" data-on={go.on || undefined} inert={!go.on}>
          <div>
            <i className="hm-dock-rule" aria-hidden="true" />
            <button type="button" className="pill hm-go" data-kind="prime" disabled={!go.ready} onClick={go.onReview}>
              {go.order ? "Review order" : "Review"}
              <Arrow />
            </button>
          </div>
        </div>
      ) : null}
    </nav>
  );
}

/** Who runs on this chip, as their marks: a small door to the labs. */
function RunsPill({ gpu }: { gpu: GpuId }) {
  const on = labsOn(useLabs(), gpu);
  if (!on.length) return null;
  return (
    <button type="button" className="hm-pill hm-runs" aria-label={`${on.map((l) => l.displayName).join(", ")} run on ${gpuLabel(gpu)}. Who runs on what`} onClick={() => setStage({ panel: "labs" })}>
      <span className="coins">
        {on.map((l) => {
          const logo = labLogo(l.lab);
          return logo ? <Coin key={l.lab} name={logo} /> : null;
        })}
      </span>
      <span className="hm-runs-w">run on it</span>
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M4.5 2.5 8 6l-3.5 3.5" />
      </svg>
    </button>
  );
}

/** The fast demo: the same market on a fast clock, and how long its day is. */
interface Demo {
  on: boolean;
  mins: number;
  toggle: () => void;
}
/**
 * The door to the fast demo. Beside the words it proves on a desktop; on a phone the sentence's
 * card has no line to spare, so the same pill stands at the end of the price line's own row.
 */
function DemoPill({ demo }: { demo: Demo }) {
  return (
    <button
      type="button"
      className="hm-demo"
      aria-pressed={demo.on}
      data-cur={demo.on ? "Leave" : "Try"}
      data-own-sound=""
      onClick={(e) => {
        cue(demo.on ? "slow" : "boost");
        // the change opens from the pill (on) or closes back into it (off), its edge made of pixels
        const r = e.currentTarget.getBoundingClientRect();
        pixelReveal(demo.toggle, { x: r.left + r.width / 2, y: r.top + r.height / 2 }, demo.on ? "in" : "out");
      }}
    >
      <FastIcon />
      Fast demo
    </button>
  );
}

/** What the sentence costs, as two small facts (the words are the outcome line's own). */
function Facts({ lock, demo }: { lock: Lock; demo?: Demo }) {
  // "paid out", not "paid back" (see Outcome); a waiting rule says when its money comes home
  let facts: [string, string, boolean][] = [];
  // the sentence only: what a price of your own means right now
  const own = ownPrice(lock, false);
  if (lock.kind === "if") {
    const w = lock.waiting;
    if (w)
      facts = !w.ok
        ? [["This rule cannot be set", "right now", false]]
        : [["You set aside", usd(w.escrowUsd), true], ["Back if not used in", "30 days", false]];
  } else if (own?.is === "hold") {
    // a lock at a price of your own that cannot be had yet: it waits, then it is the lock
    facts = [["You set aside", usd(own.aside), true], ["Locks when", "sellers offer it", false]];
  } else if (own?.is === "rests") {
    // a view at a price of your own: an order that rests in the book
    facts = [["Set aside, at most", usd(own.aside), true], ["Waits in", "the order book", false]];
  } else if (own?.is === "low") {
    facts = [["Too low: these hours need up to", usd(own.need), false]];
  } else {
    const p = lock.preview;
    if (p)
      facts = !p.ok
        ? [["Only", `${Math.floor(toNum(p.maxFillable))} hours are on offer`, false]]
        : [["You put in", usd(p.cost), true], lock.kind === "view" ? ["Sell", "any time", false] : ["Paid out", "daily", false]];
  }
  return (
    <div className="hm-facts" aria-busy={facts.length ? undefined : true}>
      {facts.map(([label, value, rolls]) => (
        <p key={label} className="hm-fact-pill">
          {label} <b className="tnum">{rolls ? <Roll text={value} /> : demo?.on && value === "daily" ? `every ${demo.mins} minutes` : value}</b>
        </p>
      ))}
      {/* the door to the fast demo hangs on the words it proves, "paid out daily" (his yes, Dec 7) */}
      {/* shown even before the real chip has a price: the demo already trades then */}
      {demo ? <DemoPill demo={demo} /> : null}
    </div>
  );
}

/** Which chip: three names, one shape that slides. */
function ChipSeg({ gpu, gpus, onGpu }: Pick<HomeProps, "gpu" | "gpus" | "onGpu">) {
  const i = Math.max(0, gpus.indexOf(gpu));
  return (
    <div className="hm-seg" role="tablist" aria-label="Chip" style={{ "--n": gpus.length, "--i": i } as React.CSSProperties}>
      <i className="hm-seg-thumb" aria-hidden="true" />
      {gpus.map((g) => (
        <button key={g} type="button" role="tab" aria-selected={g === gpu} onClick={() => onGpu(g)}>
          {gpuLabel(g)}
        </button>
      ))}
    </div>
  );
}

/** The plot takes whatever height its box has. */
function Plot({ children }: { children: (h: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setH(Math.round(entry.contentRect.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="hm-plot" ref={ref}>
      {h > 60 ? children(h) : null}
    </div>
  );
}

/* ---- the tiles ----------------------------------------------------------- */

function useHeld(wallet: string | null) {
  const positions = useQuery<PositionItem[]>(wallet ? `positions:${wallet}` : null, () => api.positions(wallet!));
  const open = (positions.data ?? []).filter((p) => !p.closed);
  const ready = open.filter((p) => !p.daily && toBig(p.claimable) > 0n).length;
  return { open, ready };
}

/* ---- the page ------------------------------------------------------------ */

export function Home({ gpu, gpus, onGpu, data, lock, onReview, wallet }: HomeProps) {
  const stage = useStage();
  const page: Place = stage.panel === "chart" || !PLACES.includes(stage.panel as Place) ? "price" : (stage.panel as Place);
  // Pro: the same order as a ticket beside the chart and the order book, for people who trade
  const pro = stage.mode === "pro";
  // the demo chip: the same market on a fast clock (the API says which chip it is and how long its day is)
  const demo = data.config?.gpus.find((g) => g.demo);
  const onDemo = Boolean(demo && gpu === demo.id);
  const fast: Demo | undefined = demo ? { on: onDemo, mins: Math.round(demo.daySecs / 60), toggle: () => onGpu(onDemo ? real(gpu) : demo.id) } : undefined;
  // (a price of your own used to be dropped on the way back from Pro, when the sentence had no way
  // to show it; it now reads in the sentence and its price list, so it stays)
  // what a price of your own means here: a lock that waits (the sentence), an order that rests, or too low
  const own = ownPrice(lock, pro);
  const ownWaits = own !== null;
  const [range, setRange] = useState<RangeKey>("1M");
  const [scrub, setScrub] = useState<number | null>(null);
  const [menu, setMenu] = useState<"kind" | "why" | null>(null);
  // the menu of what the sentence does opens from wherever it was asked for (a pill, or the dock)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const openKind = (el: HTMLElement) => {
    setAnchor(el);
    setMenu((m) => (m === "kind" ? null : "kind"));
  };
  const whyRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const days = RANGES.find((r) => r.key === range)!;
  const points = useMemo(() => data.points.slice(-days.days), [data.points, days.days]);
  const read = scrub !== null ? points[scrub] : undefined;
  const move = moveOver(data.points, days.days, days.words, days.ago);
  const { ready } = useHeld(wallet);

  // A change of place is NOT a crossfade of the whole window (that dimmed the dock and the top bar
  // and replayed the title's entrance when it ended). The frame holds still; only the page inside
  // it is swapped, arrives by its own short rise, and starts at its top.
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [page, pro]);

  // Pro has no "if it gets there" rule on its ticket: it becomes a plain cost lock there.
  const { kind: lockKind, setKind } = lock;
  useEffect(() => {
    if (pro && lockKind === "if") setKind("cost");
  }, [pro, lockKind, setKind]);

  // this layout has the sentence only (the trading panel has not been moved over yet)
  const p = lock.preview;
  // drawn on the price chart, so it must be a price level: the rate, never the down-side token's own price
  // the level the chart marks is the price the sentence says (a price of your own, when there is one)
  const at = lock.kind === "if" ? lock.trigger : lock.cap !== null ? (lock.price ?? undefined) : p?.ok ? rateOf(lock.side, p.avgPrice, lock.series) : undefined;
  const word = lock.kind === "if" ? "If above" : !pro && lock.kind === "view" ? "Your price" : "Lock";
  const level = useMemo(() => (at ? { value: toNum(at), label: `${word} ${usd(at)}` } : null), [at, word]);
  const end = monthWord(lock.series);
  const ahead = useMemo(() => {
    if (!level) return null;
    if (lock.kind === "if") return { above: "Locks here", below: "", end, good: "above" as const };
    if (!p?.ok) return null;
    // A price of your own that cannot be had right now (a lock that waits, an order that rests, or
    // one too low to place) has no fill yet: the preview's gain and loss are those of buying at
    // today's offers, not of this, so the chart says neither (Dec 8 production test: Pro kept
    // +$327 / -$242 beside a waiting order; the Review sheet was right).
    if (ownWaits) return null;
    const win = `+${whole(p.bestCase)}`;
    const lose = `−${whole(p.maxLoss)}`;
    return lock.side === "long" ? { above: win, below: lose, end, good: "above" as const } : { above: lose, below: win, end, good: "below" as const };
  }, [level, lock.kind, lock.side, ownWaits, p, end]);

  const kinds = KINDS;
  const kind = kinds.find((k) => k.key === lock.kind)!;
  const price = read?.value ?? data.today?.value;

  const seg = <ChipSeg gpu={gpu} gpus={gpus} onGpu={onGpu} />;
  const moved = (
    <p className="hm-chip" data-dir={read ? undefined : move?.dir}>
      {read || !move || move.dir === "flat" ? null : (
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d={move.dir === "up" ? "M3 9l6-6M4.5 3H9v4.5" : "M3 3l6 6M9 4.5V9H4.5"} />
        </svg>
      )}
      {read ? "Posted that day" : (move?.words ?? " ")}
    </p>
  );
  const kindButton = (cls: string) => (
    <button type="button" className={cls} aria-haspopup="dialog" aria-expanded={menu === "kind"} onClick={(e) => openKind(e.currentTarget)}>
      <KindIcon kind={lock.kind} />
      {kind.tab}
      <Caret />
    </button>
  );
  const review = (
    <button type="button" className="pill hm-go" data-kind="prime" disabled={!canReview(lock, pro)} onClick={onReview}>
      {own?.is === "rests" ? "Review order" : "Review"}
      <Arrow />
    </button>
  );
  const source =
    data.today && data.config ? (
      <button ref={whyRef} type="button" className="hm-why" aria-haspopup="dialog" aria-expanded={menu === "why"} onClick={() => setMenu(menu === "why" ? null : "why")}>
        <i aria-hidden="true" />
        {data.today.writer !== "standby" ? data.config.cre.badge : "Standby"}
      </button>
    ) : null;
  const chart = (
    <Plot>
      {(h) => (
        <PriceChart
          points={points}
          scrub={scrub}
          onScrub={setScrub}
          height={h - 26}
          level={scrub === null ? level : null}
          ahead={scrub === null ? ahead : null}
          marks={false}
          drawKey={`hm:${gpu}:${range}`}
          from={points[0] ? dayLabel(points[0].day, false) : undefined}
        />
      )}
    </Plot>
  );
  return (
    <div className="hm" data-look="words" data-mono="true" data-page={page} data-pro={pro || undefined} data-gpu={real(gpu)} data-demo={onDemo || undefined}>
      <Dock page={page} places={PLACES} ready={ready} kind={lock.kind} tip={kind.tab} open={menu === "kind"} onKind={openKind} go={{ on: !pro, ready: canReview(lock, pro), order: own?.is === "rests", onReview }} />
      {/* what scrolls under the dock dissolves before it gets there */}
      <i className="hm-dockfade" aria-hidden="true" />
      {/* a phone only: what scrolls up under the top row dissolves before it reaches it */}
      <i className="hm-topfade" aria-hidden="true" />
      <main className="hm-main" ref={mainRef}>
        {/* the flame and word leave with the page when it scrolls, like the rest of the top */}
        <Brand />
        {/* what you have: in the page's top corner, and it leaves with the page when it scrolls */}
        <div className="hm-top">
          <div className="seg hm-mode" role="tablist" aria-label="Mode" style={{ "--n": 2, "--i": pro ? 1 : 0 } as React.CSSProperties}>
            <i className="seg-thumb" aria-hidden="true" />
            <button type="button" role="tab" aria-selected={!pro} onClick={() => setStage({ mode: "say", panel: "chart" })}>
              Simple
            </button>
            <button type="button" role="tab" aria-selected={pro} onClick={() => setStage({ mode: "pro", panel: "chart" })}>
              Pro
            </button>
          </div>
          <Balance />
          <SoundDisc />
          <ThemeDisc />
        </div>
        {page === "yours" ? (
          <YoursPage key="yours" wallet={wallet} />
        ) : page === "labs" ? (
          <LabsPage gpu={gpu} gpus={gpus} onGpu={onGpu} />
        ) : page === "news" ? (
          <NewsPage gpu={gpu} gpus={gpus} onGpu={onGpu} points={data.points} />
        ) : pro ? (
          <div className="hm-page hm-pro" key="pro">
            <section className="hm-tile hm-pro-chart" aria-label="The price, day by day">
              <header className="hm-pro-head">
                <div>
                  {seg}
                  <p className="hm-pro-price tnum">
                    <b>
                      {price ? <Roll text={usd(price)} /> : <span className="hm-noprice">…</span>}
                    </b>
                    <span>{read ? dayLabel(read.day, false) : onDemo ? "replayed price" : "an hour today"}</span>
                  </p>
                  {moved}
                </div>
                <div className="hm-tools">
                  {source}
                  <RangeTabs range={range} onRange={setRange} />
                </div>
              </header>
              {chart}
            </section>
            <div className="hm-pro-side">
              <Ticket lock={lock} onReview={onReview} />
              <BookSides asks={lock.book?.asks ?? []} bids={lock.book?.bids ?? []} spread={lock.book?.spread ?? null} what={`${gpuLabel(gpu)} ${monthWord(lock.series)}, ${lock.side === "long" ? "up" : "down"} side`} onPrice={lock.setCap} canWait={lock.book?.openBook === true} />
            </div>
          </div>
        ) : (
          <div className="hm-page hm-one" key="price">
            <header className="hm-hero">
              {/* two small pills over the sentence: who is speaking, and the price right now */}
              <div className="hm-headrow">
                {kindButton("hm-pill")}
                <p className="hm-pill hm-live tnum">
                  <i aria-hidden="true" />
                  <b>{gpuLabel(gpu)}</b>
                  {price ? <Roll text={usd(price)} /> : <span className="hm-noprice">…</span>}
                  <span>{read ? dayLabel(read.day, false) : onDemo ? "replayed price" : "an hour today"}</span>
                </p>
                <RunsPill gpu={gpu} />
              </div>
              <section className="hm-say" data-morph="" aria-label="Your sentence">
                <Sentence lock={lock} gpu={gpu} gpus={gpus} onGpu={onGpu} />
                <Facts lock={lock} demo={fast} />
                {onDemo && demo ? (
                  <p className="hm-demo-note">
                    A day passes every {Math.round(demo.daySecs / 60)} minutes here, so you can watch daily pay arrive. Prices replay real H100 history.
                  </p>
                ) : null}
                {review}
              </section>
            </header>
            <section className="hm-band" aria-label="The price, day by day">
              <div className="hm-tools">
                {source}
                <RangeTabs range={range} onRange={setRange} />
                {/* a phone only (see DemoPill) */}
                {fast ? <DemoPill demo={fast} /> : null}
              </div>
              {chart}
            </section>
          </div>
        )}
      </main>

      <Picker open={menu === "kind"} onClose={() => setMenu(null)} anchor={anchor} label="What do you want to do" width={500}>
        <KindMenu lock={lock} onDone={() => setMenu(null)} />
      </Picker>

      <Picker open={menu === "why"} onClose={() => setMenu(null)} anchor={whyRef.current} label="Why this price" width={400}>
        <WhyPrice today={data.today} config={data.config} gpu={gpu} />
      </Picker>
    </div>
  );
}
