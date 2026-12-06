/*
  The comment tool. Press C (or use the panel), point at anything, click, write, send.
  Each note lands in apps/web/.feedback/inbox.jsonl with enough to find the exact element and to
  restore what was on screen. Dev only: the route it posts to exists only while `vite dev` runs.

  A note is feedback about the UI and nothing else.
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

function pathOf(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && parts.length < 6 && node !== document.body) {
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
    const mine = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest("#embr-fb, #embr-lab"));
    const under = (x: number, y: number) =>
      document.elementsFromPoint(x, y).find((e) => !e.closest("#embr-fb, #embr-lab") && e !== document.documentElement && e !== document.body) ?? null;

    const move = (e: PointerEvent) => {
      if (mine(e.target) || picked) return;
      const el = under(e.clientX, e.clientY);
      setHover(el ? { el, rect: el.getBoundingClientRect() } : null);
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
      const el = under(e.clientX, e.clientY);
      if (el) {
        setPicked({ el, rect: el.getBoundingClientRect() });
        setHover(null);
        setFailed(false);
      }
    };
    const kinds = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "dblclick", "contextmenu"] as const;
    for (const k of kinds) window.addEventListener(k, swallow, true);
    window.addEventListener("click", click, true);
    window.addEventListener("pointermove", move, true);
    return () => {
      delete document.documentElement.dataset.fbOn;
      for (const k of kinds) window.removeEventListener(k, swallow, true);
      window.removeEventListener("click", click, true);
      window.removeEventListener("pointermove", move, true);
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
                if (up && up !== document.body) setPicked({ el: up, rect: up.getBoundingClientRect() });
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
