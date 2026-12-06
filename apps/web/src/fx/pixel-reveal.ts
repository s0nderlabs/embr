/*
  The fast demo turns on and off the way the theme changes: the new state opens from the button that
  asked for it, over the old state held still. Here the edge of that opening is made of pixels: a
  band of small square blocks in the flame's colours that snap on ahead of the edge and snap off
  behind it, each at its own moment, so the edge is ragged like a game's speed-up and never a clean
  circle.

  How the blocks behave follows a known pixel-transition recipe (read Dec 7): blocks are squares on a
  grid, they switch instantly (no fading), and what makes it look alive is a sweep plus a random
  delay per block. Turning the demo on opens outward from the pill; turning it off closes back into it.
*/
import { flushSync } from "react-dom";
import { circleFrom } from "../lib/stage";

const CELL = 20; // css px
const LEAD = 90; // how far ahead of the edge a block may switch on
const TRAIL = 120; // how far behind it a block may linger
const MS = 780;
const COLOURS = ["#52bcf3", "#1f5fe0", "#1f5fe0", "#8f7bf0", "#382292", "#ffffff"];

/** A cubic-bezier curve solved for time, so the band can follow exactly the curve the stylesheet gives the opening. */
function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (a: number, b: number, u: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  return (t) => {
    let u = t;
    for (let i = 0; i < 8; i++) {
      const dx = at(x1, x2, u) - t;
      const slope = 3 * x1 * (1 - u) ** 2 + 6 * (x2 - x1) * u * (1 - u) + 3 * (1 - x2) * u * u;
      if (Math.abs(dx) < 1e-5 || slope === 0) break;
      u -= dx / slope;
    }
    return at(y1, y2, Math.min(1, Math.max(0, u)));
  };
}
// The two curves live here only: the stylesheet gets them (and the duration) as --fx-ease and
// --fx-ms when a reveal starts, so the circle and its band of pixels can never be tuned apart.
/** Opening: fast away from the pill, settling at the far corners. */
const OUT_CURVE = [0.22, 1, 0.36, 1] as const;
/** Closing: gathers pace and arrives at the pill without a slow crawl around it. */
const IN_CURVE = [0.5, 0, 0.25, 1] as const;
const OUT = bezier(...OUT_CURVE);
const IN = bezier(...IN_CURVE);
/** When closing, the last blocks left around the pill switch off one by one over this long. */
const SCATTER = 200;

/** A steady pseudo-random number per block, so a block keeps its own timing from frame to frame. */
function rand(i: number, salt: number): number {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export function pixelReveal(apply: () => void, at: { x: number; y: number }, dir: "out" | "in"): void {
  // far enough that the band has left the furthest corner when the opening ends
  const go = circleFrom(at, dir === "out" ? "demo-out" : "demo-in", TRAIL + CELL);
  if (!go) {
    apply();
    return;
  }
  const root = document.documentElement;
  const reach = go.reach;
  const W = window.innerWidth;
  const H = window.innerHeight;
  root.style.setProperty("--fx-ms", `${MS}ms`);
  root.style.setProperty("--fx-ease", `cubic-bezier(${(dir === "out" ? OUT_CURVE : IN_CURVE).join(", ")})`);

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  canvas.className = "fx-wave";
  canvas.width = Math.ceil(W * dpr);
  canvas.height = Math.ceil(H * dpr);
  const ctx = canvas.getContext("2d");
  const cols = Math.ceil(W / CELL);
  const rows = Math.ceil(H / CELL);
  // each block: how far it is from the pill, and its own early and late
  const cells: { x: number; y: number; d: number; on: number; off: number; c: string }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const d = Math.hypot((c + 0.5) * CELL - at.x, (r + 0.5) * CELL - at.y);
      cells.push({
        x: c * CELL,
        y: r * CELL,
        d,
        on: CELL * 0.8 + rand(i, 1) ** 2 * LEAD,
        off: CELL * 0.8 + rand(i, 2) ** 2 * TRAIL,
        c: COLOURS[Math.floor(rand(i, 3) * COLOURS.length)] ?? "#1f5fe0",
      });
    }
  }

  let raf = 0;
  const draw = (radius: number) => {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (const cell of cells) {
      // moving out, a block lights ahead of the edge and lingers behind it; moving in, the other way round
      const ahead = dir === "out" ? cell.on : cell.off;
      const behind = dir === "out" ? cell.off : cell.on;
      if (radius > cell.d - ahead && radius < cell.d + behind) {
        ctx.fillStyle = cell.c;
        ctx.fillRect(cell.x, cell.y, CELL, CELL);
      }
    }
  };

  // Closing ends ON the pill, where a knot of blocks is still lit. Removing them all at once was the
  // glitch he saw (Dec 7): they now switch off one by one, each at its own moment, then the layer goes.
  let ended = false;
  const done = () => {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    if (dir === "out" || !ctx) {
      canvas.remove();
      return;
    }
    // exactly the blocks the last frame drew: moving in, a block is lit until the edge is `off` past it
    const left = cells.filter((cell) => cell.d < cell.off);
    const t0 = performance.now();
    const fade = (now: number) => {
      const p = (now - t0) / SCATTER;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (p >= 1) {
        canvas.remove();
        return;
      }
      left.forEach((cell, i) => {
        if (rand(i, 7) > p) {
          ctx.fillStyle = cell.c;
          ctx.fillRect(cell.x, cell.y, CELL, CELL);
        }
      });
      raf = requestAnimationFrame(fade);
    };
    raf = requestAnimationFrame(fade);
  };
  const vt = go.start(() => {
    flushSync(apply);
    document.body.appendChild(canvas);
  });
  void vt.ready.then(() => {
    // the band follows the opening's own clock (not a clock of its own), so the two can never drift apart
    const which = dir === "out" ? "::view-transition-new(root)" : "::view-transition-old(root)";
    const opening = document.getAnimations().find((a) => a.effect instanceof KeyframeEffect && a.effect.pseudoElement === which);
    const t0 = performance.now();
    const tick = (now: number) => {
      const at = opening && typeof opening.currentTime === "number" ? opening.currentTime : now - t0;
      const p = Math.min(1, Math.max(0, at / MS));
      draw(dir === "out" ? OUT(p) * reach : (1 - IN(p)) * reach);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }, done);
  void vt.finished.then(done, done);
}
