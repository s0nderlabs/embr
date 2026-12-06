import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Copy text to the clipboard and say so for a moment. `state` is "idle", then "copied" for 1.4 s, or
 * "failed" when the browser will not copy (no permission, an insecure page): the text is on screen
 * to copy by hand, and the caller decides how to say so. One helper, so every Copy button behaves alike.
 */
export function useCopy(): { state: "idle" | "copied" | "failed"; copy: (text: string) => Promise<void>; reset: () => void } {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      timer.current = window.setTimeout(() => setState("idle"), 1400);
    } catch {
      setState("failed");
    }
  }, []);
  const reset = useCallback(() => {
    window.clearTimeout(timer.current);
    setState("idle");
  }, []);
  return { state, copy, reset };
}
