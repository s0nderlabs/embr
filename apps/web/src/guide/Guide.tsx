/*
  The guide (his ask, Dec 7): there is no landing page, so the app introduces itself.

  Two parts. First a welcome sheet that says what embr is in three short points, each with a small
  picture made from the app's own pieces (its price line, its sentence, the labs' real marks), and
  a plain note that this is a beta on devnet with test dollars. Then, if asked, a tour over the real
  page: a spotlight that moves from one real control to the next with a small card beside it.

  The tour's shape was learned from lsa's own (read Dec 7): a hole in a dim layer around the thing
  being shown, a card of about 320 px beside it (step count, a title, two lines, Skip and Next), the
  hole springing from one target to the next, and a step whose target is not on screen is skipped.

  It opens by itself the first time, and again from the "beta" tag beside the logo.
*/
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Coin } from "../brand/Coin";
import { EmbrLogo } from "../brand/EmbrLogo";
import { KindIcon } from "../chip/KindMenu";
import { KINDS, type Kind } from "../chip/model";
import { Picker } from "../chip/Picker";
import { BARE, setStage } from "../lib/stage";
import "./guide.css";

const SEEN = "embr.guide";
const OPEN = "embr:guide";

const TOUR = "embr:tour";

/** Open the welcome sheet from anywhere (the beta tag does). */
export function openGuide(): void {
  window.dispatchEvent(new Event(OPEN));
}
/** Start the tour itself, past the welcome sheet (the lab panel does). */
export function openTour(): void {
  window.dispatchEvent(new Event(TOUR));
}
/** Whether the welcome still opens by itself on the next load. */
export function guideOnLoad(): boolean {
  return !seen();
}
/** Make the next load a first visit again, or not. */
export function setGuideOnLoad(on: boolean): void {
  if (!on) return markSeen();
  try {
    localStorage.removeItem(SEEN);
  } catch {
    /* blocked storage: nothing to remember it in */
  }
}

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN) === "seen";
  } catch {
    return true; // blocked storage: never nag on every load
  }
}
function markSeen(): void {
  try {
    localStorage.setItem(SEEN, "seen");
  } catch {
    /* blocked storage: it simply shows again next time */
  }
}

interface Step {
  /** the real control this step shows */
  at: string;
  title: string;
  body: string;
  /** said instead on a phone, where the same control holds less */
  phone?: { title: string; body: string };
}

const STEPS: Step[] = [
  {
    at: ".say-line",
    title: "The sentence is the order",
    body: "Tap any word in a pill to change it: the month, the chip, how many hours. What you read is exactly what you sign.",
  },
  {
    at: ".hm-live",
    title: "Today's price",
    body: "What it costs to rent this chip for an hour, worked out once a day from the prices clouds post.",
  },
  {
    at: ".hm-facts",
    title: "What it costs you",
    body: "The amount you put in now. A lock pays out every day of its month, and it is fully backed, so nothing can be liquidated.",
  },
  {
    at: ".hm-demo",
    title: "See it pay in minutes",
    body: "On the real chips the first month starts on Jan 1. The fast demo is the same market with a day every 10 minutes, so you can watch a payout arrive.",
  },
  {
    at: ".hm-band",
    title: "The price, day by day",
    body: "The box on the right is the month you are locking. The most you can gain and the most you can lose are fixed before you sign.",
  },
  {
    // on a phone the button stands in the sentence's card, not in the dock
    at: ".hm-dock .hm-go, .hm-say .hm-go",
    title: "Review, then hold to sign",
    body: "Review shows the full cost first. Nothing is signed until you hold the button.",
  },
  {
    at: ".hm-dock-item[aria-label='Who runs on what']",
    title: "Who runs on what",
    body: "Which AI labs run on which chips, with where each fact was reported.",
  },
  {
    at: ".hm-dock-item[aria-label='News']",
    title: "News",
    body: "Stories about what AI compute costs and how much of it there is. Each one opens at its publisher.",
  },
  {
    at: ".hm-dock-item[aria-label='Yours']",
    title: "Yours",
    body: "What you hold, what has been paid to you so far and what is ready to collect.",
  },
  {
    at: ".hm-top",
    title: "Simple, Pro and your wallet",
    body: "Simple is the sentence. Pro is a ticket with the chart and the order book. Log in here; on devnet your wallet sheet hands out test dollars.",
    phone: { title: "Simple and Pro", body: "Simple is the sentence. Pro is a ticket with the chart and the order book. Sound and the look are beside them. Your wallet and its test dollars are in Yours." },
  },
];

const PAD = 8;
const CARD = 320;

function target(sel: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) return el;
  }
  return null;
}

export function Guide() {
  const [welcome, setWelcome] = useState(false);
  const [step, setStep] = useState<number | null>(null);

  // the first visit, once the page has had a moment to arrive; never in a clean-picture tab
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get("guide");
    if (asked === "0" || (BARE && asked !== "1")) return;
    if (asked !== "1" && seen()) return;
    const id = window.setTimeout(() => setWelcome(true), 900);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    const open = () => {
      setStep(null);
      setWelcome(true);
    };
    // the tour is told on the first page, in Simple
    const tour = () => {
      setWelcome(false);
      setStage({ panel: "chart", mode: "say" });
      window.setTimeout(() => setStep(0), 360);
    };
    window.addEventListener(OPEN, open);
    window.addEventListener(TOUR, tour);
    return () => {
      window.removeEventListener(OPEN, open);
      window.removeEventListener(TOUR, tour);
    };
  }, []);

  const closeWelcome = () => {
    setWelcome(false);
    markSeen();
  };
  const start = () => {
    markSeen();
    openTour();
  };

  return (
    <>
      <Picker open={welcome} onClose={closeWelcome} mode="sheet" label="Welcome to embr" width={900}>
        <Welcome onStart={start} onSkip={closeWelcome} />
      </Picker>
      {step !== null ? <Tour step={step} onStep={setStep} onEnd={() => setStep(null)} /> : null}
    </>
  );
}

/** The four sentences, each with who says it (the words are the kind menu's own) and what it reads like. */
const SAYS: { kind: Kind; say: string }[] = [
  { kind: "cost", say: "Lock my January H100 cost at $4.64 for 100 hours." },
  { kind: "income", say: "Lock my January H100 income at $4.59 for 100 hours." },
  { kind: "if", say: "If H100 passes $5.00, lock my January cost for 100 hours." },
  { kind: "view", say: "I think January H100 gets pricier. Back 100 hours at $4.64." },
];
const PAGES = ["What embr is", "How a lock works", "What you can say"] as const;

/**
 * The welcome, in three short pages (his word, Dec 7: the panel that explains embr should say
 * more; there is no landing page, so this is where the app explains itself). One idea a page, the
 * same box throughout: what it is, how a lock pays, the four things you can say.
 */
function Welcome({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  const [page, setPage] = useState(0);
  const last = page === PAGES.length - 1;
  // The arrow keys turn the page, the way they step the tour. Not with a modifier held (Alt and
  // Cmd with an arrow are the browser's own), and not from a field or slider that uses its arrows.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [role='slider'], [contenteditable='true']")) return;
      e.preventDefault();
      setPage((n) => (e.key === "ArrowRight" ? Math.min(n + 1, PAGES.length - 1) : Math.max(n - 1, 0)));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="gd" data-page={page}>
      <div className="gd-say">
        <div className="gd-flame">
          <EmbrLogo layout="flame" glow="auto" />
        </div>
        {/* only the words are made again on a page turn: the buttons under them stay, so a
            keyboard keeps its place on Next */}
        <div className="gd-text" key={page}>
        {page === 0 ? (
          <>
            <p className="gd-eyebrow">
              Welcome to embr <span className="hm-beta">beta</span>
            </p>
            <h2>The price of AI compute, in one sentence.</h2>
            <p className="gd-lede">
              AI runs on rented GPUs, and what an hour of one costs changes from day to day. Rent them and your bill moves. Own them and your income does. embr shows that price every day and lets you
              lock it for a month, by writing one plain sentence.
            </p>
            <p className="gd-devnet">
              <i aria-hidden="true" />
              This is a beta on Solana devnet. Everything here uses test dollars, not real money.
            </p>
          </>
        ) : page === 1 ? (
          <>
            <p className="gd-eyebrow">How a lock works</p>
            <h2>Pay one price now. Get each day's price back.</h2>
            <p className="gd-lede">
              A lock covers one month of GPU-hours. You put the money in once, at today's price for that month. Then, every day of the month, it pays you that day's price for an hour.
            </p>
            <p className="gd-devnet">
              <i aria-hidden="true" />
              It locks the market's price, not your own bill. A day's price counts inside a band set before the month is listed, from half to double. Every lock is fully backed, so nothing can be
              liquidated, and you can sell back any time.
            </p>
          </>
        ) : (
          <>
            <p className="gd-eyebrow">What you can say</p>
            <h2>Four sentences, one for each reason to be here.</h2>
            <p className="gd-lede">The first pill on the page asks who you are. Change it and the sentence changes with you. Every word in a pill can be tapped and changed.</p>
            <p className="gd-devnet">
              <i aria-hidden="true" />
              Also here: which AI labs run on which chips, the news about what compute costs, a Pro view with the order book, and an AI agent that can lock for you inside a budget you set.
            </p>
          </>
        )}
        </div>
        <div className="gd-go">
          <button type="button" className="pill" data-kind="prime" data-cur={last ? "Start" : "Next"} onClick={last ? onStart : () => setPage(page + 1)}>
            {last ? "Show me around" : "Next"}
          </button>
          <button type="button" className="gd-skip" onClick={onSkip}>
            Skip, I will explore
          </button>
          <span className="gd-dots">
            {PAGES.map((name, n) => (
              <button key={name} type="button" aria-label={`${n + 1} of ${PAGES.length}: ${name}`} aria-current={n === page ? "step" : undefined} onClick={() => setPage(n)} />
            ))}
          </span>
        </div>
      </div>

      {page === 0 ? (
        <ol className="gd-points" key="what">
          <li>
            <div className="gd-pic gd-pic-line" aria-hidden="true">
              <svg viewBox="0 0 220 84" preserveAspectRatio="none">
                <path className="gd-area" d="M0 58h22V46h24v10h26V34h22v16h26V26h24v14h22V20h28V32h26V84H0Z" />
                <path className="gd-line" pathLength={1} d="M0 58h22V46h24v10h26V34h22v16h26V26h24v14h22V20h28V32h26" />
              </svg>
              <span className="gd-tag tnum">H100 $4.61</span>
            </div>
            <h3>A daily price for GPUs</h3>
            <p>What clouds charge for an hour of an H100, H200 or B200, read from the prices they post and worked out once a day.</p>
          </li>
          <li>
            <div className="gd-pic gd-pic-say" aria-hidden="true">
              <p>
                Lock my <b>January</b> <b>H100</b>
                <br />
                cost at <em>$4.64</em>
              </p>
            </div>
            <h3>Lock it for a month</h3>
            <p>Rent GPUs? Lock what you pay. Own GPUs? Lock what you earn. Fully backed, paid out every day, and nothing can be liquidated.</p>
          </li>
          <li>
            <div className="gd-pic gd-pic-labs" aria-hidden="true">
              <span className="gd-coins">
                <Coin name="claude" />
                <Coin name="openai" />
                <Coin name="meta" />
                <Coin name="grok" />
                <Coin name="gemini" />
              </span>
              <span className="gd-chipline">
                run on <Coin name="nvidia" /> chips
              </span>
            </div>
            <h3>Know what you are locking</h3>
            <p>Which AI labs run on which chips, and the news about what compute costs, each fact with its source.</p>
          </li>
        </ol>
      ) : page === 1 ? (
        <div className="gd-how" key="how">
          <p className="gd-how-cap">An example, for someone who rents GPUs</p>
          {/* the month as the price line draws it: the lock is the level, the days move around it */}
          <div className="gd-pic gd-pic-month" aria-hidden="true">
            <svg viewBox="0 0 300 96" preserveAspectRatio="none">
              <path className="gd-area" d="M0 62h30V50h30v14h30V40h30v12h30V30h30v16h30V24h30v14h30V20h30V96H0Z" />
              <path className="gd-line" pathLength={1} d="M0 62h30V50h30v14h30V40h30v12h30V30h30v16h30V24h30v14h30V20h30" />
              <line className="gd-level" x1="0" x2="300" y1="52" y2="52" />
            </svg>
            <span className="gd-tag tnum">Your lock $4.60</span>
          </div>
          <dl className="gd-sum">
            <div>
              <dt>You lock 100 hours at $4.60</dt>
              <dd className="tnum">$460 in</dd>
            </div>
            <div>
              <dt>
                The month averages $5.00<small>Your GPU bill went up. The lock pays for it.</small>
              </dt>
              <dd className="tnum">$500 back</dd>
            </div>
            <div>
              <dt>
                The month averages $4.20<small>Less comes back, and your bill is cheaper by as much.</small>
              </dt>
              <dd className="tnum">$420 back</dd>
            </div>
          </dl>
          <p className="gd-how-own">Own GPUs? The same lock in reverse. It pays you more when the price falls, so your income holds.</p>
        </div>
      ) : (
        <ul className="gd-kinds" key="say">
          {SAYS.map(({ kind, say }) => {
            const k = KINDS.find((x) => x.key === kind);
            return (
              <li key={kind}>
                <span className="gd-kind-ico" aria-hidden="true">
                  <KindIcon kind={kind} />
                </span>
                <h3>{k?.tab}</h3>
                <p>{k?.who}</p>
                <q>{say}</q>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
}

function Tour({ step, onStep, onEnd }: { step: number; onStep: (n: number) => void; onEnd: () => void }) {
  const [box, setBox] = useState<Box | null>(null);

  const measure = useCallback((i: number): boolean => {
    const el = target(STEPS[i]?.at ?? "");
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const radius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 14;
    setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2, radius: Math.min(radius + PAD, (r.height + PAD * 2) / 2) });
    return true;
  }, []);

  // a step whose control is not on screen (the demo pill before its data, say) is skipped, forward or back
  const go = useCallback(
    (from: number, by: 1 | -1) => {
      for (let i = from + by; i >= 0 && i < STEPS.length; i += by) {
        if (target(STEPS[i]?.at ?? "")) {
          onStep(i);
          return;
        }
      }
      if (by === 1) onEnd();
    },
    [onStep, onEnd],
  );

  useLayoutEffect(() => {
    if (!measure(step)) go(step, 1);
  }, [step, measure, go]);

  useEffect(() => {
    // a scroll fires many times a frame: measure once per frame
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure(step));
    };
    const key = (e: KeyboardEvent) => {
      // Enter on a focused button (Back, Skip, anything else) is that button's own press
      const onControl = e.target instanceof HTMLElement && Boolean(e.target.closest("button, a, input, textarea, select"));
      if (e.key === "Escape") onEnd();
      else if (e.key === "ArrowRight" || (e.key === "Enter" && !onControl)) go(step, 1);
      else if (e.key === "ArrowLeft") go(step, -1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, { capture: true, passive: true });
    window.addEventListener("keydown", key, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, { capture: true });
      window.removeEventListener("keydown", key, true);
    };
  }, [step, measure, go, onEnd]);

  if (!box) return null;
  const at = STEPS[step];
  if (!at) return null;
  const s = (window.matchMedia("(max-width: 899.98px)").matches && at.phone) || at;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--z")) || 1;
  const cardW = Math.min(CARD * zoom, vw - 32);
  const below = box.top + box.height + 210 * zoom < vh;
  const left = Math.min(Math.max(box.left + box.width / 2 - cardW / 2, 16), vw - cardW - 16);
  // the card is enlarged with the page (zoom), and an enlarged box counts its own offsets enlarged too:
  // so the place is given in its own units, or it lands too far right and too low on a big window
  const place: CSSProperties = below ? { top: (box.top + box.height + 14) / zoom, left: left / zoom } : { bottom: (vh - box.top + 14) / zoom, left: left / zoom };
  // which steps have their control on screen: read once, used for the count and for "is this the last"
  const shown = STEPS.filter((x) => target(x.at));
  const n = shown.indexOf(at) + 1;
  const last = n === shown.length;

  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-label={`Tour, step ${n} of ${shown.length}: ${s.title}`}>
      <div className="tour-hole" style={{ top: box.top, left: box.left, width: box.width, height: box.height, borderRadius: box.radius }} />
      <div key={step} className="tour-card" data-below={below || undefined} style={{ ...place, width: cardW / zoom, zoom }}>
        <p className="tour-n tnum">
          {n} of {shown.length}
        </p>
        <h3>{s.title}</h3>
        <p className="tour-body">{s.body}</p>
        <div className="tour-go">
          <button type="button" className="tour-skip" onClick={onEnd}>
            {last ? "Close" : "Skip"}
          </button>
          <span>
            {n > 1 ? (
              <button type="button" className="tour-back" onClick={() => go(step, -1)}>
                Back
              </button>
            ) : null}
            <button type="button" className="tour-next" data-cur={last ? "Done" : "Next"} onClick={() => (last ? onEnd() : go(step, 1))}>
              {last ? "Done" : "Next"}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
