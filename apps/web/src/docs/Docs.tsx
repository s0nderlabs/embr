/*
  The docs, at /docs and /docs/<slug>.

  The words are not here. They are the markdown files in docs/site, written by the docs session
  and rendered at build time (docs-plugin.ts); this file is only how a page is laid out and moved
  between. The look is the app's own, not the usual docs frame (his word, Dec 7: it "must differ"
  from agate's and anima's, which put a list of chapters in a left column and a list of sections
  in a right one):

   - on a wide window the pages stand in a quiet column at the left, with a field that narrows
     them, and the sections of the page you are on at the right (his ask, Dec 8: "we need sidebar
     as well ... pleasing but also useful and informational"). Both are bare words on the ground:
     no panel, no rule between them and the reading;
   - on a phone, where there is no room for the columns, the app's dock at the foot of the
     window holds the page you are on (it opens every page in a sheet) with back and forward. A
     wide window has no dock: the column is the way around, and one more door to it would only
     be a second door;
   - "Copy page" (the page as markdown, for pasting to an agent) is a small pill at the title's
     right, a word and not an icon: the usual copy mark is the same two sheets as the Glass lamp;
   - the first page lays the groups out as a few large tiles;
   - a command and what it printed stand as one piece: a card with a recessed tray under it.

  It is a page of its own: no wallet, no price stream. Going to the app is a plain link.
*/
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { groups, pages } from "virtual:embr-docs";
import { TopMark } from "../brand/EmbrLogo";
import { Picker } from "../chip/Picker";
import { ThemeDisc } from "../chip/ThemeDisc";
import { copyText, useCopy } from "../lib/copy";
import { BARE, useStage } from "../lib/stage";
import type { DocPage } from "./types";
import "../home/home.css";
import "./docs.css";

const REPO = "https://github.com/s0nderlabs/embr/blob/main/";
// the lab's chrome (theme switch, phone view, the comment tool) is there on the docs too, in the lab only
const LAB = import.meta.env.DEV || import.meta.env.VITE_EMBR_MOCK === "1";
const LabChrome = LAB ? lazy(() => import("../lab/LabChrome")) : null;

const hrefOf = (p: DocPage) => (p.slug === "overview" ? "/docs" : `/docs/${p.slug}`);
const slugOf = (path: string) => decodeURIComponent(path.replace(/^\/docs\/?/, "").replace(/\/+$/, "")) || "overview";
/** A plain click on a link: one this page may answer itself instead of loading anew. */
const plain = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
/** Travel to a section of the page: a glide, or at once for a reader who has asked for less motion. */
function toSection(id: string, glide: boolean): void {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: glide && !calm ? "smooth" : "auto", block: "start" });
  // the heading arrived at is named for a moment (docs.css: dx-arrive)
  el.removeAttribute("data-arrived");
  void el.offsetWidth;
  el.setAttribute("data-arrived", "");
  window.setTimeout(() => el.removeAttribute("data-arrived"), 1500);
}
/**
 * The shape that marks where you are in a list (the page in the left column, the section in the
 * right one) is ONE shape that travels to the row, as the app's own selections do. This places it:
 * the list gets the row's top and height as --y and --h, and is marked once it has a place, so the
 * shape appears where it belongs and only later moves.
 */
function useMark(row: string, deps: unknown[]): React.RefObject<HTMLDivElement | null> {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const at = el.querySelector<HTMLElement>(row);
    if (!at) {
      el.removeAttribute("data-mark");
      return;
    }
    el.style.setProperty("--y", `${at.offsetTop}px`);
    el.style.setProperty("--h", `${at.offsetHeight}px`);
    if (el.hasAttribute("data-mark")) return;
    // first place: no travel from the top of the list
    el.setAttribute("data-mark", "new");
    const id = requestAnimationFrame(() => el.setAttribute("data-mark", ""));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return list;
}
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/* The icons, on the set's own canvas: 18 by 18, one line of 1.6 with round ends (ICONS.md). */
function Ico({ d, className }: { d: string; className?: string }) {
  return (
    <svg className={`dx-ico${className ? ` ${className}` : ""}`} viewBox="0 0 18 18" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
// a list: three lines, each with its mark
const LIST = "M2.5 4.6h.9M6.4 4.6h9.1M2.5 9h.9M6.4 9h9.1M2.5 13.4h.9M6.4 13.4h9.1";
const ARROW = "M3 9h12M10.4 4.4 15 9l-4.6 4.6";
const CARET = "M5.2 10.8 9 7l3.8 3.8";
// a glass, to find with
const FIND = "M12.7 7.85a4.85 4.85 0 1 1-9.7 0 4.85 4.85 0 0 1 9.7 0ZM11.4 11.4l4.1 4.1";
/** A window wide enough for the two columns beside the reading (the same line as docs.css draws). */
const WIDE = "(min-width: 1100px)";

export function Docs() {
  // (the stage paints the theme; reading it here redraws the lamp's page when it changes)
  useStage();
  const [slug, setSlug] = useState(() => slugOf(location.pathname));
  const [menu, setMenu] = useState(false);
  const page = pages.find((p) => p.slug === slug);
  const at = page ? pages.indexOf(page) : -1;
  const prev = at > 0 ? pages[at - 1] : undefined;
  const next = at >= 0 ? pages[at + 1] : undefined;
  const { state: copied, copy, reset: uncopy } = useCopy();
  // a browser that will not copy says so for a moment, then the button is itself again
  useEffect(() => {
    if (copied !== "failed") return;
    const t = window.setTimeout(uncopy, 2600);
    return () => window.clearTimeout(t);
  }, [copied, uncopy]);

  /** Go to a page (or a place in one) without loading the site again. */
  const go = useCallback((href: string) => {
    const url = new URL(href, location.href);
    const same = url.pathname === location.pathname;
    history.pushState(null, "", url.pathname + url.hash);
    setSlug(slugOf(url.pathname));
    setMenu(false);
    // within the page it glides to the section; a new page starts at its top, at once
    if (same && url.hash) toSection(decodeURIComponent(url.hash.slice(1)), true);
    else if (!url.hash) window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const back = () => setSlug(slugOf(location.pathname));
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  // a page opened at one of its sections lands on it, once the page is drawn
  useLayoutEffect(() => {
    if (location.hash) toSection(decodeURIComponent(location.hash.slice(1)), false);
  }, [slug]);

  // the tab's name and the line a link preview reads
  useEffect(() => {
    document.title = page && page.slug !== "overview" ? `${page.title} · embr docs` : "embr docs";
    if (page?.description) document.querySelector('meta[name="description"]')?.setAttribute("content", page.description);
  }, [page]);

  // "/" goes to finding a page, from anywhere that is not a field: the column's own field on a
  // wide window, the sheet of every page where there is no column
  const find = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || t?.tagName === "INPUT" || t?.tagName === "TEXTAREA") return;
      e.preventDefault();
      if (window.matchMedia(WIDE).matches) find.current?.focus();
      else setMenu(true);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  /** Inside a page: its links to other pages, and the Copy on a block of code. */
  const onBody = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const button = t.closest<HTMLButtonElement>("[data-copy]");
    if (button) {
      const code = button.parentElement?.querySelector("code")?.textContent ?? "";
      const say = (ok: boolean) => {
        button.textContent = ok ? "Copied" : "Not copied";
        window.setTimeout(() => (button.textContent = "Copy"), 1400);
      };
      void copyText(code).then(say);
      return;
    }
    const link = t.closest<HTMLAnchorElement>('a[data-doc], a.dx-anchor, a[href^="#"]');
    if (link && plain(e)) {
      e.preventDefault();
      go(link.getAttribute("href") ?? "/docs");
    }
  };
  const toPage = (p: DocPage) => (e: React.MouseEvent) => {
    if (!plain(e)) return;
    e.preventDefault();
    go(hrefOf(p));
  };

  return (
    <div className="dx" data-page={page ? page.type : "none"}>
      <header className="dx-top">
        <a className="dx-brand" href="/" aria-label="embr, the app">
          <TopMark />
        </a>
        <a className="dx-tag" href="/docs" onClick={(e) => plain(e) && (e.preventDefault(), go("/docs"))}>
          docs
        </a>
        <a className="pill dx-open" data-kind="prime" href="/">
          Open embr
        </a>
        <ThemeDisc />
      </header>

      <div className="dx-frame">
      {pages.length ? <Side current={page} field={find} onPage={toPage} onGo={go} /> : null}
      {/* (each keyed by the page so it starts afresh, and each with a key of its own: two children of
          one parent with the same key made React keep the old page's column beside the new one) */}
      <main className="dx-col" key={`page:${slug}`}>
        {page ? (
          <>
            <button type="button" className="hm-src dx-pagecopy" aria-label="Copy this page as markdown" onClick={() => void copy(page.md)}>
              {copied === "copied" ? "Copied" : copied === "failed" ? "Not copied" : "Copy page"}
            </button>
            <article className="dx-body" onClick={onBody} dangerouslySetInnerHTML={{ __html: page.html }} />
            {page.slug === "overview" ? <Groups current={page} onPage={toPage} /> : null}
            <footer className="dx-foot">
              {prev || next ? (
                <nav className="dx-steps" aria-label="Previous and next page">
                  {prev ? (
                    <a className="hm-tile dx-step" href={hrefOf(prev)} onClick={toPage(prev)}>
                      <small>Previous</small>
                      <b>{prev.nav}</b>
                    </a>
                  ) : null}
                  {next ? (
                    <a className="hm-tile dx-step" data-next="" href={hrefOf(next)} onClick={toPage(next)}>
                      <small>Next</small>
                      <b>{next.nav}</b>
                    </a>
                  ) : null}
                </nav>
              ) : null}
              {page.checked || page.source.length ? (
                <p className="dx-meta">
                  {page.checked ? <span>Checked against the code {day(page.checked)}</span> : null}
                  {page.source.map((s) => (
                    <a key={s} href={REPO + s} target="_blank" rel="noreferrer">
                      {s.split("/").pop()}
                    </a>
                  ))}
                </p>
              ) : null}
            </footer>
          </>
        ) : (
          <div className="dx-body">
            <h1 className="dx-title">{pages.length ? "No such page" : "Nothing here yet"}</h1>
            <p className="dx-lead">{pages.length ? "That page is not in the docs. Every page is in the list below." : "The docs are on their way."}</p>
            {pages.length ? <Groups onPage={toPage} /> : null}
          </div>
        )}
      </main>
      {page && page.sections.length > 1 ? <OnThisPage key={`sections:${slug}`} page={page} onGo={go} /> : null}
      </div>

      {pages.length ? (
        <>
          <i className="dx-dockfade" aria-hidden="true" />
          <nav className="dx-dock" aria-label="Docs">
            <button type="button" className="dx-dock-menu" aria-haspopup="dialog" aria-expanded={menu} aria-label={`${page?.title ?? "Docs"}. Every page`} onClick={() => setMenu(true)}>
              <Ico d={LIST} />
              <span>{page ? page.nav : "Docs"}</span>
              <Ico d={CARET} className="dx-caret" />
            </button>
            <Step page={prev} back onPage={toPage} />
            <Step page={next} onPage={toPage} />
          </nav>
          <Contents open={menu} onClose={() => setMenu(false)} current={page} onPage={toPage} onGo={go} />
        </>
      ) : null}

      {LabChrome && !BARE ? (
        <Suspense fallback={null}>
          <LabChrome />
        </Suspense>
      ) : null}
    </div>
  );
}

/** Back or forward by one page: an arrow in the dock, greyed at either end of the set. */
function Step({ page, back, onPage }: { page: DocPage | undefined; back?: boolean; onPage: (p: DocPage) => (e: React.MouseEvent) => void }) {
  const word = back ? "Previous" : "Next";
  if (!page)
    return (
      <span className="dx-dock-step" data-back={back ? "" : undefined} aria-disabled="true">
        <Ico d={ARROW} />
      </span>
    );
  return (
    <a className="dx-dock-step" data-back={back ? "" : undefined} href={hrefOf(page)} aria-label={`${word}: ${page.nav}`} title={`${word}: ${page.nav}`} onClick={onPage(page)}>
      <Ico d={ARROW} />
    </a>
  );
}

/** The pages of each group, in the brief's order; a group named in a file but not in the list comes last. */
function grouped(list: DocPage[]): { name: string; pages: DocPage[] }[] {
  const names = [...groups, ...new Set(list.map((p) => p.group).filter((g) => !groups.includes(g)))];
  return names.map((name) => ({ name, pages: list.filter((p) => p.group === name) })).filter((g) => g.pages.length);
}

/** What a field finds: every word typed must be in a page's name, its line, its group or its sections. */
function search(q: string): DocPage[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return pages;
  return pages.filter((p) => {
    const hay = `${p.title} ${p.nav} ${p.description} ${p.group} ${p.sections.map((s) => s.text).join(" ")}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** The pages, as a column beside the reading (a wide window only): a field that narrows them, then each group. */
function Side({
  current,
  field,
  onPage,
  onGo,
}: {
  current: DocPage | undefined;
  field: React.RefObject<HTMLInputElement | null>;
  onPage: (p: DocPage) => (e: React.MouseEvent) => void;
  onGo: (href: string) => void;
}) {
  const [q, setQ] = useState("");
  const found = useMemo(() => search(q), [q]);
  const list = useMark('a[aria-current="page"]', [current, found]);
  return (
    <aside className="dx-side" aria-label="Pages">
      <label className="dx-side-find">
        <Ico d={FIND} />
        <input
          ref={field}
          type="search"
          placeholder="Find a page"
          aria-label="Find a page"
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && found[0]) {
              onGo(hrefOf(found[0]));
              setQ("");
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              setQ("");
              e.currentTarget.blur();
            }
          }}
        />
        <kbd aria-hidden="true">/</kbd>
      </label>
      <div className="dx-side-list" ref={list}>
      {found.length ? (
        grouped(found).map((g) => (
          <section key={g.name}>
            <h2>{g.name}</h2>
            <ul>
              {g.pages.map((p) => (
                <li key={p.slug}>
                  <a href={hrefOf(p)} aria-current={p === current ? "page" : undefined} title={p.description || undefined} onClick={onPage(p)}>
                    {p.nav}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="dx-side-none">No page has that in it.</p>
      )}
      </div>
    </aside>
  );
}

/** The sections of the page being read, at its right (a wide window only); the one in view is marked. */
function OnThisPage({ page, onGo }: { page: DocPage; onGo: (href: string) => void }) {
  const [at, setAt] = useState<string | null>(null);
  // while the page glides to a section that was pressed, the mark is already there: it does not
  // run through every section on the way
  const held = useRef(0);
  // the section that was pressed stays the marked one for as long as its heading is in view: a
  // short section's neighbour, or the foot of the page, must not take the mark from it
  const pressed = useRef<string | null>(null);
  const list = useMark('a[aria-current="location"]', [at]);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      if (performance.now() < held.current) return;
      if (pressed.current) {
        const top = document.getElementById(pressed.current)?.getBoundingClientRect().top ?? -1;
        if (top >= -4 && top < window.innerHeight * 0.6) return setAt(pressed.current);
        pressed.current = null;
      }
      // else: the section whose heading has last come up to the top of the window; at the very
      // foot of the page, where the last headings can never get that high, the last one
      const line = 112;
      const foot = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      if (foot && page.sections.length) return setAt(page.sections[page.sections.length - 1]!.id);
      let cur: string | null = null;
      for (const s of page.sections) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= line) cur = s.id;
      }
      setAt(cur);
    };
    const on = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    // the glide has ended: read again from where it stopped
    const ended = () => {
      held.current = 0;
      on();
    };
    read();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("scrollend", ended);
    window.addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", on);
      window.removeEventListener("scrollend", ended);
      window.removeEventListener("resize", on);
    };
  }, [page]);
  return (
    <aside className="dx-toc" aria-label="On this page">
      <h2>On this page</h2>
      <div className="dx-toc-list" ref={list}>
        <ul>
          {page.sections.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={s.id === at ? "location" : undefined}
                onClick={(e) => {
                  if (!plain(e)) return;
                  e.preventDefault();
                  setAt(s.id);
                  pressed.current = s.id;
                  held.current = performance.now() + 1200;
                  onGo(`#${s.id}`);
                }}
              >
                {s.text}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

/** Every group as a large tile: a name, then its pages as rows that say what each is for. */
function Groups({ current, onPage }: { current?: DocPage; onPage: (p: DocPage) => (e: React.MouseEvent) => void }) {
  const list = grouped(pages.filter((p) => p !== current));
  return (
    <div className="dx-groups">
      {list.map((g) => (
        <section key={g.name} className="hm-tile dx-group">
          <h2>{g.name}</h2>
          <ul>
            {g.pages.map((p) => (
              <li key={p.slug}>
                <a href={hrefOf(p)} onClick={onPage(p)}>
                  <b>{p.nav}</b>
                  {p.description ? <small>{p.description}</small> : null}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Every page, in a sheet over the dock, with a field that finds one by its name, its line or its sections. */
function Contents({
  open,
  onClose,
  current,
  onPage,
  onGo,
}: {
  open: boolean;
  onClose: () => void;
  current: DocPage | undefined;
  onPage: (p: DocPage) => (e: React.MouseEvent) => void;
  onGo: (href: string) => void;
}) {
  const [q, setQ] = useState("");
  const [over, setOver] = useState<DocPage | null>(null);
  useEffect(() => {
    if (!open) {
      setQ("");
      setOver(null);
    }
  }, [open]);
  const found = useMemo(() => search(q), [q]);
  const said = over ?? current;
  return (
    <Picker open={open} onClose={onClose} mode="sheet" label="Every page" width={720}>
      <div className="dx-menu" onMouseLeave={() => setOver(null)}>
        <input
          className="dx-find"
          type="search"
          placeholder="Find a page"
          aria-label="Find a page"
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            // Enter goes to the first page found
            if (e.key === "Enter" && found[0]) onGo(hrefOf(found[0]));
          }}
        />
        {found.length ? (
          <div className="dx-menu-cols">
            {grouped(found).map((g) => (
              <section key={g.name}>
                <h3>{g.name}</h3>
                <ul>
                  {g.pages.map((p) => (
                    <li key={p.slug}>
                      <a href={hrefOf(p)} aria-current={p === current ? "page" : undefined} onMouseEnter={() => setOver(p)} onFocus={() => setOver(p)} onClick={onPage(p)}>
                        {p.nav}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className="dx-menu-none">No page has that in it.</p>
        )}
        {/* one line at the foot says what the page under the pointer is for (as the app's own menu does) */}
        {said?.description && found.length ? (
          <p className="dx-menu-said" key={said.slug}>
            {said.description}
          </p>
        ) : null}
      </div>
    </Picker>
  );
}
