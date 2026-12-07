import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Copy text to the clipboard and say so for a moment. `state` is "idle", then "copied" for 1.4 s, or
 * "failed" when the browser will not copy (no permission, an insecure page): the text is on screen
 * to copy by hand, and the caller decides how to say so. One helper, so every Copy button behaves alike.
 */
/** Copy through a field selected off screen: for a browser that will not take the clipboard call. */
function copyByHand(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/**
 * Copy, and say whether it worked. The clipboard call first; where the browser has none (a page
 * not served securely) or refuses it (no permission, a window without focus), the older way.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyByHand(text);
  }
}

export function useCopy(): { state: "idle" | "copied" | "failed"; copy: (text: string) => Promise<void>; reset: () => void } {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    window.clearTimeout(timer.current);
    const ok = await copyText(text);
    setState(ok ? "copied" : "failed");
    // ("failed" stays until the caller resets it: where a link is shown once, the hint to copy it by hand must not pass)
    if (ok) timer.current = window.setTimeout(() => setState("idle"), 1400);
  }, []);
  const reset = useCallback(() => {
    window.clearTimeout(timer.current);
    setState("idle");
  }, []);
  return { state, copy, reset };
}
