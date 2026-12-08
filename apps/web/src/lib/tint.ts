/*
  The bands a phone browser draws around the page (his iPhone, Dec 8: black bands above the page
  and around the address bar while the page itself was Light).

  Safari on iOS 26 no longer reads the theme-color tag. It colours its own top band and the band
  around its address bar from the page: the body's background, or a part fixed to that edge. And
  it looks when the page loads or scrolls, not when a colour changes. embr is one window that never
  scrolls, so after a change of look made by hand the bands kept the old look's colour (he had
  loaded the page in Glass and switched to Light: both bands stayed Glass's #05070d).

  So after the look changes, the page gives Safari the two things that make it look again: a scroll
  of one pixel and back, and the strips fixed to the top and foot laid out afresh. The reader stays
  where they were, and nothing here runs on any other browser.

  NOT verified on a device from here (no phone to drive): the cause is read from his screenshot
  (both bands sampled at exactly Glass's ground) and from WebKit's own bug reports.
*/
const IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ||
    // (?retint=1 runs it on any browser, to see that it leaves nothing behind)
    new URLSearchParams(location.search).has("retint"));

let busy = false;

function nudge(): void {
  // one at a time: two overlapping runs would each undo the other's undoing
  if (busy) return;
  busy = true;
  const root = document.documentElement;
  const strips = [...document.querySelectorAll<HTMLElement>(".hm-topfade, .hm-dockfade")];
  const y = window.scrollY;
  // a page that already scrolls (the docs) only needs the pixel, taken from where the reader is;
  // the app never scrolls, so it is given two pixels of room for the length of a frame
  const scrolls = root.scrollHeight > window.innerHeight + 1;
  if (!scrolls) root.style.minHeight = "calc(100% + 2px)";
  window.scrollTo(0, y > 0 ? y - 1 : 1);
  // the strips fixed to the top and foot are laid out again, a pixel taller: they stay in place and
  // keep their look (taking them away for the frame showed the page through them)
  for (const s of strips) s.style.height = `${s.offsetHeight + 1}px`;
  requestAnimationFrame(() => {
    for (const s of strips) s.style.height = "";
    window.scrollTo(0, y);
    if (!scrolls) root.style.minHeight = "";
    busy = false;
  });
}

/** Ask the phone's browser to colour its bands from the page again: once now, once when the change of look has finished opening. */
export function retint(): void {
  if (!IOS) return;
  requestAnimationFrame(nudge);
  window.setTimeout(nudge, 900);
}

// the device itself going light or dark changes the page's look too, with no press on the lamp
if (IOS) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retint);
