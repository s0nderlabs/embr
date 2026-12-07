/*
  embr's own cursor, and the three sounds wired to what you do.

  How the cursor is made follows OurSpaces (read in its source, Dec 7), whose own-cursor is a real
  element riding the real pointer:
  - its position is written straight to the element on every pointer move. No transition and no
    React state: "a CSS transition can only ever add to the lag".
  - the system arrow is hidden only while ours is on screen, so there is always exactly one.
  - only for a mouse or trackpad; touch never sees it.
  - it arrives once with a small rise (opacity 0, scale 0.8, 7 px), 380 ms.
  What is embr's own: three shapes to choose between while it is being tried (his ask, Dec 7:
  something "not mainstream and looking too usual"):
  - arrow: the usual shape in the flame's colours, with a word beside it saying what a press does.
  - flame: the logo's flame itself, upright as in the logo, its tip the point; same word beside it.
  - lens: no arrow at all. A small soft disc that closes around whatever it is over and becomes
    that thing's highlight (the way an iPad's pointer does), then lets go when you leave.
*/
import { useEffect, useRef, useState } from "react";
import { FLAME_CORE, FLAME_HEIGHT, FLAME_OUTER, FLAME_TIP } from "./flame";
import { cue, setSound } from "./sound";
import "./fx.css";

/*
  A pointer that can hover and is not a finger. Not "(pointer: fine)": his own browser (qutebrowser,
  on QtWebEngine) answers "pointer: none" on a Mac with a trackpad, so asking for "fine" switched
  every hover state and this cursor off for him (measured Dec 7).
*/
const FINE = "(hover: hover) and (not (pointer: coarse))";
/** How tall the flame cursor is drawn. */
const FLAME_PX = 30;
// Only where you really type. A checkbox, a switch or a slider is an <input> too, but it is pressed,
// not typed in (his catch, Dec 7: the cursor turned into the text bar over the "Pay out every day" switch).
const TYPING = "input:not([type='checkbox'], [type='radio'], [type='range'], [type='button'], [type='submit']), textarea, select, [contenteditable='true']";

export type CursorKind = "off" | "arrow" | "flame" | "lens";

/** What the lens may close around: something you press that is no bigger than a wide pill. */
const PRESSABLE = "button, a, label:has(input[type='checkbox']), input[type='checkbox'], input[type='radio'], [role='tab'], [role='switch'], [role='slider']";
const fits = (r: DOMRect) => r.width <= 440 && r.height <= 130 && r.width > 0;

export function Fx({ cursor, sound }: { cursor: CursorKind; sound: boolean }) {
  const node = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<string | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => setSound(sound), [sound]);

  // the sounds: a tap for anything pressed, a softer "set" when the press chooses a value
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
      // a control that plays its own sound when it acts (the fast demo) does not also get the tap
      if (!el || (el as HTMLButtonElement).disabled || el.closest("[data-own-sound]")) return;
      cue(el.closest(".km-row, .pick-row, .say-done, .stx-about, .hm-chipgo") ? "set" : "tap");
    };
    window.addEventListener("pointerdown", down, { passive: true });
    return () => window.removeEventListener("pointerdown", down);
  }, []);

  useEffect(() => {
    if (cursor === "off" || !window.matchMedia(FINE).matches) return;
    const root = document.documentElement;
    let seen = false;
    let label: string | null = null;
    // the lens only: what it has closed around, and where the pointer really is
    let held: Element | null = null;
    let px = 0;
    let py = 0;
    const move = (x: number, y: number) => {
      if (node.current) node.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };
    const hold = () => {
      const el = node.current;
      const disc = lens.current;
      if (!el || !disc || !held) return;
      const r = held.getBoundingClientRect();
      // it sits on the thing, and leans a little toward where the pointer is inside it
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      move(cx + (px - cx) * 0.06, cy + (py - cy) * 0.1);
      disc.style.width = `${r.width + 10}px`;
      disc.style.height = `${r.height + 10}px`;
      const radius = Number.parseFloat(getComputedStyle(held).borderTopLeftRadius) || 12;
      disc.style.borderRadius = `${Math.min(radius + 5, (r.height + 10) / 2)}px`;
    };
    const free = () => {
      const disc = lens.current;
      if (!disc) return;
      disc.style.width = "";
      disc.style.height = "";
      disc.style.borderRadius = "";
    };
    const place = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      // back from a finger to the mouse (a laptop with a touch screen): the flame returns
      node.current?.removeAttribute("data-finger");
      px = e.clientX;
      py = e.clientY;
      if (held) hold();
      else move(px, py);
      if (!seen) {
        seen = true;
        root.dataset.cursor = "embr";
        setShown(true);
      }
    };
    const over = (e: PointerEvent) => {
      // what a finger lands on is not what the mouse is over: the label and the lens stay the mouse's
      if (e.pointerType === "touch") return;
      const t = e.target instanceof Element ? e.target : null;
      const el = node.current;
      if (!el) return;
      // where you type, the system's own text cursor is the right one
      el.toggleAttribute("data-away", Boolean(t?.closest(TYPING)));
      const next = t?.closest<HTMLElement>("[data-cur]")?.dataset.cur ?? null;
      if (next !== label) {
        label = next;
        setTip(next);
      }
      if (cursor !== "lens") return;
      const can = t?.closest(PRESSABLE) ?? null;
      const target = can && !(can as HTMLButtonElement).disabled && fits(can.getBoundingClientRect()) ? can : null;
      el.toggleAttribute("data-near", Boolean(can) && !target);
      if (target === held) return;
      held = target;
      // the change of shape travels; following the pointer never does
      el.setAttribute("data-morph", "");
      window.setTimeout(() => el.removeAttribute("data-morph"), 220);
      el.toggleAttribute("data-held", Boolean(held));
      if (held) hold();
      else {
        free();
        move(px, py);
      }
    };
    const down = (e: PointerEvent) => {
      // a finger has no cursor: where the screen is touched, the flame steps out until the mouse moves again
      // (it used to stay drawn where the mouse last was, over whatever was tapped)
      // (its own mark, not data-out: leaving and entering the page write that one)
      if (e.pointerType === "touch") {
        node.current?.setAttribute("data-finger", "");
        return;
      }
      node.current?.setAttribute("data-down", "");
    };
    const up = () => node.current?.removeAttribute("data-down");
    const leave = () => node.current?.setAttribute("data-out", "");
    const enter = () => node.current?.removeAttribute("data-out");
    // a frame inside the page (the lab's phone view) takes the pointer without the page ever
    // "leaving": hide while it is in there, or two cursors show at once
    const framed = (e: PointerEvent) => {
      if (e.target instanceof HTMLIFrameElement) leave();
      else enter();
    };
    // what the lens sits on can move under it (a page scrolls, a sheet opens)
    const again = () => {
      if (held && !held.isConnected) {
        held = null;
        node.current?.removeAttribute("data-held");
        free();
        move(px, py);
      } else if (held) hold();
    };
    window.addEventListener("pointermove", place, { passive: true });
    window.addEventListener("pointerover", over, { passive: true });
    window.addEventListener("pointerover", framed, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    window.addEventListener("scroll", again, { passive: true, capture: true });
    window.addEventListener("click", again, { passive: true });
    root.addEventListener("pointerleave", leave);
    root.addEventListener("pointerenter", enter);
    return () => {
      window.removeEventListener("pointermove", place);
      window.removeEventListener("pointerover", over);
      window.removeEventListener("pointerover", framed);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("scroll", again, { capture: true });
      window.removeEventListener("click", again);
      root.removeEventListener("pointerleave", leave);
      root.removeEventListener("pointerenter", enter);
      delete root.dataset.cursor;
      setShown(false);
      setTip(null);
    };
  }, [cursor]);

  if (cursor === "off") return null;
  return (
    <div ref={node} className="cur" data-kind={cursor} data-shown={shown || undefined} aria-hidden="true">
      {cursor === "lens" ? (
        <div ref={lens} className="cur-lens" />
      ) : (
        <div className="cur-in">
          {cursor === "flame" ? (
            // the logo's own flame, standing exactly as it does in the logo (never turned: a turned
            // flame leans the other way and reads as the logo in reverse, his catch, Dec 7); its tip is the point
            <svg className="cur-flame" width="1" height="1" viewBox="0 0 1 1">
              <defs>
                <linearGradient id="cur-flame" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="-100">
                  <stop offset="0" stopColor="#52bcf3" />
                  <stop offset="0.45" stopColor="#0b4ca8" />
                  <stop offset="1" stopColor="#382292" />
                </linearGradient>
              </defs>
              <g className="cur-flame-body">
                <g transform={`scale(${FLAME_PX / FLAME_HEIGHT}) translate(${-FLAME_TIP[0]} ${-FLAME_TIP[1]})`}>
                  <path d={FLAME_OUTER} fill="url(#cur-flame)" stroke="#fff" strokeWidth={(1.6 * FLAME_HEIGHT) / FLAME_PX} strokeLinejoin="round" paintOrder="stroke" />
                  <path d={FLAME_CORE} fill="#cfe8ff" />
                </g>
              </g>
            </svg>
          ) : (
            <svg className="cur-arrow" width="22" height="26" viewBox="0 0 22 26">
              <defs>
                <linearGradient id="cur-flame" x1="3" y1="2" x2="12" y2="24" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#6cc9f8" />
                  <stop offset="0.55" stopColor="#1f6fe0" />
                  <stop offset="1" stopColor="#3a2aa8" />
                </linearGradient>
              </defs>
              <path d="M2.4 2.2 19 12.2l-7.3 1.9-3 8.6Z" fill="url(#cur-flame)" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
          )}
          <span className="cur-tip" data-on={tip ? "" : undefined}>
            {tip ?? ""}
          </span>
        </div>
      )}
    </div>
  );
}

/** A few specks thrown outward when a lock signs: the one moment the app celebrates. */
export function Burst() {
  const bits = Array.from({ length: 14 }, (_, i) => {
    const turn = (i / 14) * 360 + (i % 2 ? 9 : -6);
    const far = 54 + ((i * 37) % 34);
    return { turn, far, size: 5 + (i % 3) * 2, hue: i % 4, wait: (i % 5) * 18 };
  });
  return (
    <span className="fx-burst" aria-hidden="true">
      {bits.map((b, i) => (
        <i key={i} data-hue={b.hue} style={{ "--turn": `${b.turn}deg`, "--far": `${b.far}px`, "--size": `${b.size}px`, "--wait": `${b.wait}ms` } as React.CSSProperties} />
      ))}
    </span>
  );
}
