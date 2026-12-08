/*
  The stage: everything about HOW the lab is shown that the mock server cannot know
  (which theme, which chip, which wallet persona, which place). Money state never lives here:
  trades, payouts and rules go through the mock server and come back over REST and live events.

  Kept in localStorage so a reload shows the same thing. `?solo=1` keeps it in sessionStorage instead,
  so a screenshot run or a second tab cannot overwrite what he is looking at.
*/
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { type GpuId, realGpuOf } from "@embr/client";
import { retint } from "./tint";

/**
 * How the app is lit. Light and dark are the same flat page; "glass" is the dark page standing on
 * one blue light, with every floating piece made of glass (his three modes, Dec 7). "system"
 * follows the device and can only ever mean light or dark: glass is always a choice.
 */
export type ThemeChoice = "system" | "light" | "dark" | "glass";
export type WalletPersona = "none" | "fixture";
/** Lab only: look at the app in a desktop window or inside a phone-sized frame. */
export type Device = "desktop" | "phone";
/** The sentence, or the trading panel. Only ever changed by the switch in the top bar. */
export type Mode = "say" | "pro";
/** The places of the app: the sentence with its price line, who runs on what, the news, and what is yours. */
export type Panel = "chart" | "labs" | "news" | "yours";
const PANELS: Panel[] = ["chart", "labs", "news", "yours"];
const THEMES: ThemeChoice[] = ["system", "light", "dark", "glass"];
const CURSORS: Stage["cursor"][] = ["off", "arrow", "flame", "lens"];
const GPU_ID = /^d?(H100|H200|B200)$/;

export interface Stage {
  theme: ThemeChoice;
  gpu: GpuId;
  wallet: WalletPersona;
  panel: Panel;
  mode: Mode;
  device: Device;
  /** Effects, each its own switch while they are being tried (his ask, Dec 7): embr's own cursor, sound, and motion extras. */
  cursor: "off" | "arrow" | "flame" | "lens";
  sound: boolean;
  fx: boolean;
  /** Bumped when a default should win over what was saved earlier. */
  rev: number;
}

export const FIXTURE_WALLET = "GxKxH7dd252ksDCC6Aw7DUFjmqPdu67jTykKMz36dWWC";

/** The page's two grounds, for the browser's bars (the same values as --ground in home.css). */
const GROUND = { light: "#f5f5f5", dark: "#0b0b0c", glass: "#05070d" };

const KEY = "embr.stage";
const DEFAULTS: Stage = {
  theme: "light",
  gpu: "H100",
  wallet: "fixture",
  panel: "chart",
  mode: "say",
  device: "desktop",
  cursor: "flame",
  sound: true,
  fx: true,
  rev: 11,
};

const params = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
export const SOLO = params.get("solo") === "1";
/** `?bare=1` hides the lab's own chrome (panel, comment tool) for clean pictures. */
export const BARE = params.get("bare") === "1";
/** Inside the lab's phone view: a touch screen has no cursor of its own. */
export const FRAMED = params.get("frame") === "phone";

function storage(): Storage | null {
  try {
    return SOLO ? sessionStorage : localStorage;
  } catch {
    return null;
  }
}

function read(): Stage {
  let saved: Partial<Stage> & { lit?: boolean } = {};
  try {
    saved = JSON.parse(storage()?.getItem(KEY) ?? "{}") as Partial<Stage>;
  } catch {
    saved = {};
  }
  // rev 11: glass used to be "dark" with a separate switch; it is a theme of its own now.
  if (saved.rev !== DEFAULTS.rev) {
    if (saved.lit && saved.theme === "dark") saved.theme = "glass";
    saved.rev = DEFAULTS.rev;
  }
  const fromUrl: Partial<Stage> = {};
  const theme = params.get("theme");
  if (theme && THEMES.includes(theme as ThemeChoice)) fromUrl.theme = theme as ThemeChoice;
  const gpu = params.get("gpu");
  if (gpu && GPU_ID.test(gpu)) fromUrl.gpu = gpu as GpuId;
  const panel = params.get("panel");
  if (panel && PANELS.includes(panel as Panel)) fromUrl.panel = panel as Panel;
  const mode = params.get("mode");
  if (mode === "say" || mode === "pro") fromUrl.mode = mode;
  const device = params.get("device");
  if (device === "desktop" || device === "phone") fromUrl.device = device;
  const flag = (name: "sound" | "fx") => {
    const v = params.get(name);
    if (v === "1" || v === "0") fromUrl[name] = v === "1";
  };
  const cur = params.get("cursor");
  if (cur && CURSORS.includes(cur as Stage["cursor"])) fromUrl.cursor = cur as Stage["cursor"];
  flag("sound");
  flag("fx");
  const merged: Stage = {
    theme: fromUrl.theme ?? saved.theme ?? DEFAULTS.theme,
    gpu: fromUrl.gpu ?? saved.gpu ?? DEFAULTS.gpu,
    wallet: saved.wallet ?? DEFAULTS.wallet,
    panel: fromUrl.panel ?? saved.panel ?? DEFAULTS.panel,
    mode: fromUrl.mode ?? saved.mode ?? DEFAULTS.mode,
    device: fromUrl.device ?? saved.device ?? DEFAULTS.device,
    cursor: fromUrl.cursor ?? (CURSORS.includes(saved.cursor as Stage["cursor"]) ? (saved.cursor as Stage["cursor"]) : DEFAULTS.cursor),
    sound: fromUrl.sound ?? (typeof saved.sound === "boolean" ? saved.sound : DEFAULTS.sound),
    fx: fromUrl.fx ?? (typeof saved.fx === "boolean" ? saved.fx : DEFAULTS.fx),
    rev: DEFAULTS.rev,
  };
  // Anything saved by an older build or typed by hand falls back to a known value.
  if (!THEMES.includes(merged.theme)) merged.theme = DEFAULTS.theme;
  if (!GPU_ID.test(String(merged.gpu))) merged.gpu = DEFAULTS.gpu;
  if (merged.wallet !== "none" && merged.wallet !== "fixture") merged.wallet = DEFAULTS.wallet;
  if (!PANELS.includes(merged.panel)) merged.panel = DEFAULTS.panel;
  if (merged.mode !== "say" && merged.mode !== "pro") merged.mode = DEFAULTS.mode;
  if (merged.device !== "desktop" && merged.device !== "phone") merged.device = DEFAULTS.device;
  return merged;
}

// Inside the lab's phone view there is no real notch to report, so the page is told the
// iPhone 15's own insets: 59 at the top (the island), 34 at the foot (the home bar).
if (typeof document !== "undefined" && params.get("frame") === "phone") {
  document.documentElement.style.setProperty("--safe-top", "59px");
  document.documentElement.style.setProperty("--safe-bottom", "34px");
}

let state: Stage = read();
const subs = new Set<() => void>();

function paint(s: Stage): void {
  const root = document.documentElement;
  // glass is the dark page with its light on: the same dark tokens, plus what stands behind them
  if (s.theme === "system") delete root.dataset.theme;
  else root.dataset.theme = s.theme === "glass" ? "dark" : s.theme;
  if (s.theme === "glass") root.dataset.lit = "";
  else delete root.dataset.lit;
  // The stylesheet still keys its rules on the names this look had while it was one of several
  // tries in the lab. They are constants now.
  root.dataset.dir = "mono";
  root.dataset.go = "dock";
  root.dataset.pane = "bridge";
  root.dataset.ground = "blue";
  root.dataset.gpu = realGpuOf(s.gpu);
  if (s.fx) root.dataset.fx = "";
  else delete root.dataset.fx;
  // A phone browser tints its own bars with the page's ground. A theme chosen by hand may not be
  // the device's, so both tags are set to it; "follow the device" puts each back on its own.
  const [light, dark] = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (light && dark) {
    const chosen = s.theme === "system" ? null : GROUND[s.theme];
    light.content = chosen ?? GROUND.light;
    dark.content = chosen ?? GROUND.dark;
  }
}

export function getStage(): Stage {
  return state;
}

export function setStage(patch: Partial<Stage>): void {
  const look = state.theme;
  state = { ...state, ...patch };
  try {
    storage()?.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private window or blocked storage: the choice still holds for this page */
  }
  paint(state);
  if (state.theme !== look) retint();
  for (const fn of subs) fn();
}

export function useStage(): Stage {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => state,
  );
}

if (typeof document !== "undefined") {
  paint(state);
  // Another tab changed the stage: follow it (not in solo mode).
  window.addEventListener("storage", (e) => {
    if (SOLO || e.key !== KEY) return;
    const look = state.theme;
    state = read();
    paint(state);
    if (state.theme !== look) retint();
    for (const fn of subs) fn();
  });
}

/**
 * Change the theme as one move that starts where it was asked for: the new look opens as a circle
 * from the button, over the old look held still. Both sides stay sharp the whole way (a plain
 * crossfade passes through a muddy half-light, half-dark frame). Falls back to a plain change in
 * older browsers, or for someone who asked for less motion.
 */
export function reveal(patch: Partial<Stage>, at: { x: number; y: number }): void {
  const go = circleFrom(at, "theme");
  if (!go) {
    setStage(patch);
    return;
  }
  // while it runs nothing eases its own colours: the new look is already final under the circle
  go.start(() => flushSync(() => setStage(patch)));
}

/** A view transition as the browser gives it back. */
export interface CircleRun {
  ready: Promise<unknown>;
  finished: Promise<unknown>;
}

/**
 * The start of every change that opens as a circle from where it was asked for (the theme, the fast
 * demo): the checks, the centre and how far the circle must reach, and the mark on the root that
 * the stylesheet keys its animation on (`data-via`). Returns null when it should be a plain change:
 * an older browser, someone who asked for less motion, or another one already running.
 * `margin` is how far past the furthest corner the edge must travel (the demo's band of pixels).
 */
export function circleFrom(at: { x: number; y: number }, via: string, margin = 0): { reach: number; start: (apply: () => void) => CircleRun } | null {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => CircleRun };
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  if (!doc.startViewTransition || calm || root.dataset.via) return null;
  // far enough to cover the corner furthest from where it starts
  const reach = Math.hypot(Math.max(at.x, window.innerWidth - at.x), Math.max(at.y, window.innerHeight - at.y)) + margin;
  return {
    reach,
    start: (apply) => {
      root.style.setProperty("--rv-x", `${at.x}px`);
      root.style.setProperty("--rv-y", `${at.y}px`);
      root.style.setProperty("--rv-r", `${Math.ceil(reach)}px`);
      root.dataset.via = via;
      const run = doc.startViewTransition!(apply);
      const done = () => {
        if (root.dataset.via === via) delete root.dataset.via;
      };
      run.finished.then(done, done);
      return run;
    },
  };
}

/** The wallet address the app should behave as, or null when logged out. */
export function walletOf(s: Stage): string | null {
  return s.wallet === "fixture" ? FIXTURE_WALLET : null;
}
