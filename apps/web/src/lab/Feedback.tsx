/*
  The comment tool. Press C (or use the panel), point at anything, click, write, send.
  Each note lands in apps/web/.feedback/inbox.jsonl with enough to find the exact element and to
  restore what was on screen. Dev only: the route it posts to exists only while `vite dev` runs.

  A note is feedback about the UI and nothing else.

  The phone view is a second page inside a frame (LabChrome's PhoneFrame). What happens in a frame
  never reaches this window, so the tool also listens inside that frame and places what it finds
  there in this window's own measure (`rectOf`). Without this it could not point at anything on
  the phone (his word, Dec 7: "that commenter is not working in mobile view").
*/
import { useCallback, useEffect, useRef, useState } from "react";
import { getStage } from "../lib/stage";

interface Target {
  el: Element;
  rect: DOMRect;
}

interface Sent {
  id: string;
  text: string;
}

type Status = Record<string, { status?: string; reply?: string }>;

const FRAMEWORK = /^(Suspense|StrictMode|Fragment|Lazy|Profiler|LabChrome|Feedback|App)$/;

/** React component names above a DOM node, nearest first (dev builds keep real names). */
function componentsOf(el: Element): string[] {
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
  if (!key) return [];
  const names: string[] = [];
  let fiber = (el as unknown as Record<string, unknown>)[key] as { type?: unknown; return?: unknown } | undefined;
  while (fiber && names.length < 7) {
    const t = fiber.type as { name?: string; displayName?: string } | string | undefined;
    const name = typeof t === "function" || typeof t === "object" ? (t?.displayName ?? t?.name) : undefined;
    if (name && !FRAMEWORK.test(name) && names[names.length - 1] !== name) names.push(name);
    fiber = fiber.return as typeof fiber;
  }
  return names;
}

/** The phone view's frame, when it is on screen. */
function phoneFrame(): HTMLIFrameElement | null {
  return document.querySelector<HTMLIFrameElement>(".lab-phone iframe");
}

/** Where an element is in THIS window, also when it lives inside the phone view's frame. */
function rectOf(el: Element): DOMRect {
  const r = el.getBoundingClientRect();
  const frame = el.ownerDocument.defaultView?.frameElement;
  if (!frame) return r;
  const f = frame.getBoundingClientRect();
  return new DOMRect(f.left + r.left, f.top + r.top, r.width, r.height);
}

/** The topmost thing at a point of a page that is neither the tool itself nor the bare page. */
function under(doc: Document, x: number, y: number): Element | null {
  return doc.elementsFromPoint(x, y).find((e) => !e.closest("#embr-fb, #embr-lab") && e !== doc.documentElement && e !== doc.body) ?? null;
}

function pathOf(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && parts.length < 6 && node !== node.ownerDocument.body) {
    const cls = typeof node.className === "string" ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".") : "";
    parts.unshift(`${node.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`);
    node = node.parentElement;
  }
  return parts.join(" > ");
}

function resolvedTheme(): "light" | "dark" {
  const stamped = document.documentElement.dataset.theme;
  if (stamped === "light" || stamped === "dark") return stamped;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

async function post(body: Record<string, unknown>): Promise<string | null> {
  try {
    const res = await fetch("/__notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return null;
    const json = (await res.json()) as { id?: string };
    return json.id ?? null;
  } catch {
    return null;
  }
}

export function Feedback({ on, onOff }: { on: boolean; onOff: () => void }) {
  const [hover, setHover] = useState<Target | null>(null);
  const [picked, setPicked] = useState<Target | null>(null);
  const [text, setText] = useState("");
  const [sent, setSent] = useState<Sent[]>([]);
  const [status, setStatus] = useState<Status>({});
  const [failed, setFailed] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const reset = useCallback(() => {
    setHover(null);
    setPicked(null);
    setText("");
  }, []);

  // While commenting, the app underneath must not react: swallow everything at the capture phase.
  useEffect(() => {
    if (!on) {
      reset();
      return;
    }
    document.documentElement.dataset.fbOn = "1";
    // (a node of the frame's page is not this page's `Element`: ask the node itself)
    const mine = (t: EventTarget | null) => Boolean((t as Element | null)?.closest?.("#embr-fb, #embr-lab"));
    // an event's point is in the measure of the page it happened in: look there
    const at = (e: MouseEvent) => {
      const doc = (e.view ?? window).document;
      const el = under(doc, e.clientX, e.clientY);
      // the frame itself is not a thing to comment on: what is inside it is
      return el && !(el.tagName === "IFRAME") ? { el, rect: rectOf(el) } : null;
    };

    const move = (e: PointerEvent) => {
      if (mine(e.target) || picked) return;
      setHover(at(e));
    };
    const swallow = (e: Event) => {
      if (mine(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const click = (e: MouseEvent) => {
      if (mine(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const hit = at(e);
      if (hit) {
        setPicked(hit);
        setHover(null);
        setFailed(false);
      }
    };
    const kinds = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "dblclick", "contextmenu"] as const;
    const listen = (w: Window) => {
      for (const k of kinds) w.addEventListener(k, swallow, true);
      w.addEventListener("click", click, true);
      w.addEventListener("pointermove", move, true);
      return () => {
        for (const k of kinds) w.removeEventListener(k, swallow, true);
        w.removeEventListener("click", click, true);
        w.removeEventListener("pointermove", move, true);
      };
    };
    const offHere = listen(window);
    // the phone view: the same ears inside its frame, put back whenever the frame loads a new page
    // (the lab makes a new frame whenever the look, chip, place or mode changes, and the phone view
    // can be opened after comment mode is on: the frame is looked for again whenever the page changes)
    let frame: HTMLIFrameElement | null = null;
    let offFrame = () => {};
    const hook = () => {
      offFrame();
      const w = frame?.contentWindow;
      if (!w) return;
      const off = listen(w);
      const root = w.document.documentElement;
      root.style.cursor = "crosshair";
      offFrame = () => {
        off();
        root.style.cursor = "";
      };
    };
    const find = () => {
      const now = phoneFrame();
      if (now === frame) return;
      frame?.removeEventListener("load", hook);
      frame = now;
      hook();
      frame?.addEventListener("load", hook);
    };
    find();
    const watch = new MutationObserver(find);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => {
      delete document.documentElement.dataset.fbOn;
      watch.disconnect();
      offHere();
      offFrame();
      frame?.removeEventListener("load", hook);
    };
  }, [on, picked, reset]);

  useEffect(() => {
    if (picked) area.current?.focus();
  }, [picked]);

  // Esc closes the open box first, then leaves comment mode.
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (picked) reset();
      else onOff();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [on, picked, reset, onOff]);

  // Poll what has been handled, so the counter can say "2 of 3 done".
  useEffect(() => {
    if (!sent.length) return;
    let alive = true;
    const pull = () =>
      fetch("/__notes/status")
        .then((r) => r.json() as Promise<Status>)
        .then((s) => alive && setStatus(s))
        .catch(() => {});
    void pull();
    const t = setInterval(pull, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [sent.length]);

  async function save() {
    if (!picked || !text.trim()) return;
    const el = picked.el;
    const r = picked.rect;
    const view = el.ownerDocument.defaultView ?? window;
    const id = await post({
      type: "note",
      text: text.trim(),
      target: {
        components: componentsOf(el),
        path: pathOf(el),
        words: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 220),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        html: el.outerHTML.slice(0, 600),
      },
      // a note made in the phone view says so, with the page the phone was really on
      ...(view !== window ? { frame: { url: view.location.href, w: view.innerWidth, h: view.innerHeight } } : {}),
      screen: { page: "chip", scrollY: Math.round(window.scrollY) },
      stage: getStage(),
      theme: resolvedTheme(),
      viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
      url: location.href,
    });
    if (!id) {
      setFailed(true);
      return;
    }
    setSent((s) => [...s, { id, text: text.trim() }]);
    reset();
  }

  async function send() {
    await post({ type: "go", stage: getStage(), url: location.href });
    onOff();
  }

  const done = sent.filter((s) => status[s.id]?.status === "done").length;
  const ring = picked ?? hover;

  // Keep the note box on screen: under the element when there is room, else above it.
  const boxStyle = picked
    ? (() => {
        const w = Math.min(340, window.innerWidth - 24);
        const left = Math.max(12, Math.min(picked.rect.left, window.innerWidth - w - 12));
        const below = picked.rect.bottom + 10;
        const top = below + 210 < window.innerHeight ? below : Math.max(12, picked.rect.top - 220);
        return { left, top, width: w };
      })()
    : undefined;

  if (!on && !sent.length) return null;

  return (
    <div id="embr-fb">
      {on && ring ? (
        <i
          className="fb-ring"
          data-picked={picked ? true : undefined}
          style={{ left: ring.rect.left - 3, top: ring.rect.top - 3, width: ring.rect.width + 6, height: ring.rect.height + 6 }}
        />
      ) : null}

      {on ? (
        <div className="fb-bar">
          <span>{picked ? "Write your note" : "Point at anything and click"}</span>
          {sent.length ? <b>{sent.length} noted</b> : null}
          <button type="button" data-kind="go" disabled={!sent.length} onClick={() => void send()}>
            Done, send to Claude
          </button>
          <button type="button" onClick={onOff} aria-label="Leave comment mode">
            Esc
          </button>
        </div>
      ) : (
        <div className="fb-count" title="Comments sent this session">
          {done} of {sent.length} comments handled
        </div>
      )}

      {on && picked ? (
        <div className="fb-box" style={boxStyle}>
          <p className="fb-what">{componentsOf(picked.el).slice(0, 3).join(" in ") || pathOf(picked.el).split(" > ").pop()}</p>
          <textarea
            ref={area}
            value={text}
            maxLength={2000}
            placeholder="What should change here?"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void save();
              }
            }}
          />
          {failed ? <p className="fb-fail">Could not save. Is the dev server running on localhost?</p> : null}
          <div className="fb-row">
            <button
              type="button"
              onClick={() => {
                const up = picked.el.parentElement;
                if (up && up !== up.ownerDocument.body) setPicked({ el: up, rect: rectOf(up) });
              }}
            >
              Wider
            </button>
            <button type="button" onClick={reset}>
              Cancel
            </button>
            <button type="button" data-kind="go" disabled={!text.trim()} onClick={() => void save()}>
              Note it
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
