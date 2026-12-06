import { useLayoutEffect, useState } from "react";

/**
 * A row of tabs whose chosen one is marked by ONE pill that slides between them, instead of a
 * background that blinks off one tab and on another. Put the returned ref on the row; the row
 * finds its chosen tab (aria-selected or aria-pressed) and tells its stylesheet where it is
 * (`--tx`, `--tw`). The first placing never travels: `data-thumb` turns from "new" to "on" a
 * frame later, and only "on" eases.
 */
export function useThumb<T extends HTMLElement>(chosen: unknown) {
  // kept in state, not a plain ref: a row that only appears once its data has loaded must be placed then
  const [row, setRow] = useState<T | null>(null);
  useLayoutEffect(() => {
    if (!row) return;
    const place = () => {
      const on = row.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
      if (!on) {
        row.removeAttribute("data-thumb");
        return;
      }
      row.style.setProperty("--tx", `${on.offsetLeft}px`);
      row.style.setProperty("--tw", `${on.offsetWidth}px`);
      if (!row.hasAttribute("data-thumb")) {
        row.setAttribute("data-thumb", "new");
        requestAnimationFrame(() => row.isConnected && row.setAttribute("data-thumb", "on"));
      }
    };
    place();
    // a late font or a count that changes moves every tab after it
    const watch = new ResizeObserver(place);
    watch.observe(row);
    for (const tab of row.children) watch.observe(tab);
    return () => watch.disconnect();
  }, [row, chosen]);
  return setRow;
}
