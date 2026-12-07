/*
  The lamp: one disc, three looks. It lives in a file of its own so a page that is not the app
  (the docs) can carry it without the rest of the sentence's parts.
*/
import { reveal, type ThemeChoice, useStage } from "../lib/stage";

const NEXT: Record<ThemeChoice, ThemeChoice> = { system: "light", light: "dark", dark: "glass", glass: "light" };
const THEME_WORD: Record<ThemeChoice, string> = { system: "Follows your device", light: "Light", dark: "Dark", glass: "Glass" };

/**
 * One disc, three modes: Light, Dark, Glass (his idea, Dec 7). Following the device is where a
 * first visit starts; it can only mean light or dark, so it is not a stop on the button.
 */
export function ThemeDisc() {
  const { theme } = useStage();
  return (
    <button type="button" className="disc theme-disc" data-theme-choice={theme} aria-label={`Theme: ${THEME_WORD[theme]}. Tap to change.`} title={THEME_WORD[theme]}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        reveal({ theme: NEXT[theme] }, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
    >
      <svg className="td-sun" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4.4" />
        <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.35 5.35l1.55 1.55M17.1 17.1l1.55 1.55M5.35 18.65 6.9 17.1M17.1 6.9l1.55-1.55" />
      </svg>
      <svg className="td-moon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M19.6 14.6A8 8 0 0 1 9.4 4.4a8 8 0 1 0 10.2 10.2Z" />
      </svg>
      {/* glass: two panes, the front one catching light at its corner */}
      <svg className="td-glass" viewBox="0 0 24 24" aria-hidden="true">
        <rect className="is-back" x="9" y="3.6" width="11.4" height="11.4" rx="3.2" />
        <rect x="3.6" y="9" width="11.4" height="11.4" rx="3.2" />
        <path d="M6.6 14.2v-.6a1.6 1.6 0 0 1 1.6-1.6h.6" />
      </svg>
      <svg className="td-auto" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="7.6" />
        <path className="is-solid" d="M12 4.4a7.6 7.6 0 0 1 0 15.2Z" />
      </svg>
    </button>
  );
}
