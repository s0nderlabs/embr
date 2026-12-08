import type { Panel } from "../lib/stage";

/*
  The four places, drawn for the bar. One canvas (18 by 18, one unit is one pixel at the size they
  are shown), one line (1.6, round ends and joins), live area 2.5 to 15.5. The rules are in
  apps/web/ICONS.md: read it before adding a fifth.
*/
const PATHS: Record<Panel, string> = {
  // the daily price as embr draws it: a line that moves in steps
  chart: "M2.5 13.4h2.9V8.3h3.3v3.1h3.1V4.6h3.7",
  // a flask: the labs
  labs: "M6.1 2.5h5.8M7.2 2.5v4.3l-3.9 6.5a1.45 1.45 0 0 0 1.25 2.2h8.9a1.45 1.45 0 0 0 1.25-2.2l-3.9-6.5V2.5M5.3 11.3h7.4",
  // a newspaper: the front page with the next sheet tucked behind its left edge
  news: "M3.75 14.5h9.85a1.9 1.9 0 0 0 1.9-1.9V5.4a1.9 1.9 0 0 0-1.9-1.9H6.9A1.9 1.9 0 0 0 5 5.4v7.85a1.25 1.25 0 0 1-2.5 0V8.2M8.2 7.2h4.3M8.2 10.7h4.3",
  // a wallet: what is yours
  yours: "M15.5 7.5V5.9A1.9 1.9 0 0 0 13.6 4H4.4a1.9 1.9 0 0 0-1.9 1.9v6.7a1.9 1.9 0 0 0 1.9 1.9h9.2a1.9 1.9 0 0 0 1.9-1.9V11M15.5 7.5h-3.1a1.75 1.75 0 0 0 0 3.5h3.1Z",
};

export function NavIcon({ name }: { name: Panel }) {
  return (
    <svg className="nav-ico" viewBox="0 0 18 18" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/*
  The eighth: an open book, for the docs. Two pages meeting at the spine, no lines on them: the
  newspaper in the same dock already has the lines, and at this size a second lined page would
  read as the same thing. Same canvas, line and live area as the others (ICONS.md).
*/
const DOCS = "M2.5 3.6h3.9A2.6 2.6 0 0 1 9 6.2v8.3a1.9 1.9 0 0 0-1.9-1.9H2.5ZM15.5 3.6h-3.9A2.6 2.6 0 0 0 9 6.2v8.3a1.9 1.9 0 0 1 1.9-1.9h4.6Z";

export function DocsIcon() {
  return (
    <svg className="nav-ico" viewBox="0 0 18 18" aria-hidden="true">
      <path d={DOCS} />
    </svg>
  );
}

/*
  The small arrow of a link that leaves the app (the Evidence link under a price, the docs in the
  dock). Drawn once here; each place styles its own size and line.
*/
export function OutArrow({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 8l4-4M4.6 4H8v3.4" />
    </svg>
  );
}

/*
  The fifth icon of the set, not a place: a letter, for logging in by email. Same canvas, line and
  live area as the four above (ICONS.md): the envelope's body with its flap as one stroke.
*/
const MAIL = "M4.4 4h9.2a1.9 1.9 0 0 1 1.9 1.9v6.2a1.9 1.9 0 0 1-1.9 1.9H4.4a1.9 1.9 0 0 1-1.9-1.9V5.9A1.9 1.9 0 0 1 4.4 4ZM3 5.200l5.050 4.150a1.500 1.500 0 0 0 1.900 0L15 5.200";

export function MailIcon() {
  return (
    <svg className="nav-ico" viewBox="0 0 18 18" aria-hidden="true">
      <path d={MAIL} />
    </svg>
  );
}

/*
  The sixth: fast forward, for the demo's fast clock. Two open arrowheads, same line and live area.
*/
const FAST = "M3.5 4.75 8.25 9 3.5 13.25M9.75 4.75 14.5 9l-4.75 4.25";

export function FastIcon() {
  return (
    <svg className="nav-ico" viewBox="0 0 18 18" aria-hidden="true">
      <path d={FAST} />
    </svg>
  );
}

/*
  The seventh: an agent, for a connected AI agent whose maker is not known (the connector link works
  in any client, so the engine cannot say whose it is, and a company's mark would be a guess). A
  head with two eyes and an antenna: same canvas, line, corner radius and live area as the others.
*/
const AGENT = "M9 2.5V6M5.4 6h7.2a1.9 1.9 0 0 1 1.9 1.9v4.7a1.9 1.9 0 0 1-1.9 1.9H5.4a1.9 1.9 0 0 1-1.9-1.9V7.9A1.9 1.9 0 0 1 5.4 6ZM6.9 9.5V11M11.1 9.5V11";

export function AgentIcon() {
  return (
    <svg className="nav-ico" viewBox="0 0 18 18" aria-hidden="true">
      <path d={AGENT} />
    </svg>
  );
}
