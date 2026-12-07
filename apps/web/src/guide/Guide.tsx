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
    at: ".hm-dock .hm-go",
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

function Welcome({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div className="gd">
      <div className="gd-say">
        <div className="gd-flame">
          <EmbrLogo layout="flame" glow="auto" />
        </div>
        <p className="gd-eyebrow">
          Welcome to embr <span className="hm-beta">beta</span>
        </p>
        <h2>The price of AI compute, in one sentence.</h2>
        <p className="gd-lede">
          AI runs on rented GPUs, and what they cost changes. embr shows that price every day and lets you lock it for a month, by writing one plain sentence.
        </p>
        <p className="gd-devnet">
          <i aria-hidden="true" />
          This is a beta on Solana devnet. Everything here uses test dollars, not real money.
        </p>
        <div className="gd-go">
          <button type="button" className="pill" data-kind="prime" data-cur="Start" onClick={onStart}>
            Show me around
          </button>
          <button type="button" className="gd-skip" onClick={onSkip}>
            Skip, I will explore
          </button>
        </div>
      </div>

      <ol className="gd-points">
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
  const s = STEPS[step];
  if (!s) return null;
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
  const n = shown.indexOf(s) + 1;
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
