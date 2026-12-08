/*
  Five small sounds: a tap for anything you press, a soft "set" when a press chooses a value, a
  light pop when a lock signs, and a rising and a falling sweep for the fast demo going on and off.

  The first three are the same clips OurSpaces uses (his ask, Dec 7: theirs are "thocky", the ones first
  synthesised here were not), taken from Mixkit and trimmed here: see public/sounds/README.md for
  each clip's name, id and licence. How they are played also follows OurSpaces (read in its
  source): a handful of cues and no more, each at its own low volume, a cached Audio element that is
  cloned for every play so quick taps overlap instead of cutting each other off.
*/
export type Cue = "tap" | "set" | "done" | "boost" | "slow";

const FILES: Record<Cue, string> = {
  tap: "sounds/tap.mp3",
  set: "sounds/set.mp3",
  done: "sounds/done.mp3",
  // the fast demo turning on (a short rising retro sweep) and off (the same sweep backwards)
  boost: "sounds/boost.mp3",
  slow: "sounds/slow.mp3",
};
/** tap, set and done at the levels OurSpaces plays them; the two demo sweeps set to sit beside them. */
const LEVELS: Record<Cue, number> = { tap: 0.34, set: 0.42, done: 0.52, boost: 0.4, slow: 0.34 };

const cache = new Map<Cue, HTMLAudioElement>();
let on = true;
let fetched = false;

function clip(name: Cue): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  let a = cache.get(name);
  if (!a) {
    a = new Audio(`${import.meta.env.BASE_URL}${FILES[name]}`);
    a.preload = "auto";
    cache.set(name, a);
  }
  return a;
}

/** Turn sound on or off. The first time it is on, the clips are fetched so the first tap is not late. */
export function setSound(enabled: boolean): void {
  on = enabled;
  if (!enabled || fetched) return;
  fetched = true;
  for (const name of Object.keys(FILES) as Cue[]) clip(name)?.load();
}

/** Play a cue. Silent when sound is off, and silent (never an error) before the first tap. */
export function cue(name: Cue): void {
  if (!on) return;
  const base = clip(name);
  if (!base) return;
  const a = base.cloneNode(true) as HTMLAudioElement;
  a.volume = LEVELS[name];
  void a.play().catch(() => {
    /* the browser refuses sound before the first real press: nothing to do */
  });
}
