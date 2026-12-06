import { useState } from "react";

/**
 * A number that changes by rolling only the characters that changed, up when the value rose and
 * down when it fell. Nothing moves on first paint.
 */
export function Roll({ text, className }: { text: string; className?: string }) {
  const value = Number(text.replace(/[^0-9.-]/g, ""));
  // What is showing now and what it replaced, kept as state (not a ref written during render),
  // so React may render this twice and still see the same "before".
  const [shown, setShown] = useState({ text, value });
  const [before, setBefore] = useState<{ text: string; value: number } | null>(null);
  if (shown.text !== text) {
    setBefore(shown);
    setShown({ text, value });
  }
  const dir = !before || Number.isNaN(value) || value === before.value ? 0 : value > before.value ? 1 : -1;
  const first = before === null;

  const chars = [...text];
  const old = before ? [...before.text] : [];
  // Compare from the right so "$9.99" to "$10.00" keeps the cents aligned.
  return (
    <span className={`roll ${className ?? ""}`} aria-label={text} role="text">
      {chars.map((c, i) => {
        const fromRight = chars.length - 1 - i;
        const was = old[old.length - 1 - fromRight];
        const changed = !first && was !== c;
        return (
          <span
            aria-hidden="true"
            // A changed character gets a new key, so it remounts and plays its entrance once.
            key={changed ? `${fromRight}:${c}:${text}` : `${fromRight}`}
            className={`roll-c${changed ? " is-in" : ""}${/[0-9]/.test(c) ? " is-digit" : ""}`}
            data-dir={dir >= 0 ? "up" : "down"}
          >
            {c}
          </span>
        );
      })}
    </span>
  );
}
