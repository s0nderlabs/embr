/*
  The phone's on-screen keyboard, told to the stylesheet.

  iOS does not shrink the page when the keyboard opens: it lays the keyboard OVER the foot of the
  page, so anything pinned there (the sentence's card with its hours field, the dock) ends up
  behind it. The visual viewport is the part still showing, so the difference is the keyboard's
  height. While it is open the root carries `data-kb` and `--kb` (that height in px); the phone
  rules in home.css lift the card over it and put the dock away. Android shrinks the page itself,
  the difference stays 0 there, and nothing is set.

  The shape of this is lsa's runner app's (studied Dec 7: it does the same from its phone stage).
  Not yet tried on a real phone: neither the lab's phone view nor a device emulation has a keyboard.
*/
const OPEN_FROM = 140; // a browser bar sliding away is tens of px; a keyboard is hundreds

export function watchKeyboard(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  let frame = 0;
  const read = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    // a pinch-zoom shrinks the visual viewport too: only an unzoomed page can be read this way
    if (kb > OPEN_FROM && vv.scale < 1.02) {
      root.dataset.kb = "";
      root.style.setProperty("--kb", `${Math.round(kb)}px`);
    } else if ("kb" in root.dataset) {
      delete root.dataset.kb;
      root.style.removeProperty("--kb");
    }
  };
  // the keyboard slides in over several frames: once a frame is enough
  const on = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(read);
  };
  vv.addEventListener("resize", on);
  vv.addEventListener("scroll", on);
  read();
  return () => {
    cancelAnimationFrame(frame);
    vv.removeEventListener("resize", on);
    vv.removeEventListener("scroll", on);
  };
}
