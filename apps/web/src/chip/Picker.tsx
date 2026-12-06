import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const WIDE = "(min-width: 760px) and (hover: hover)";

interface Props {
  open: boolean;
  onClose: () => void;
  /** The element the picker belongs to. On wide screens it opens right under it. */
  anchor?: HTMLElement | null;
  /** "sheet": bottom sheet on a phone, centred dialog on a wide screen. "pop": anchored popover when wide. */
  mode?: "pop" | "sheet";
  label: string;
  width?: number;
  children: ReactNode;
}

/**
 * One surface for every picker and sheet. It opens where the tap happened: an anchored popover on a
 * wide screen, a bottom sheet under the thumb on a phone. Esc, a tap outside or a drag down closes it.
 */
export function Picker({ open, onClose, anchor, mode = "pop", label, width = 400, children }: Props) {
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const fn = () => setWide(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);

  useEffect(() => {
    if (open) {
      setShown(true);
      setClosing(false);
      return;
    }
    if (!shown) return;
    setClosing(true);
    const t = setTimeout(() => {
      setShown(false);
      setClosing(false);
    }, 170);
    return () => clearTimeout(t);
  }, [open]);

  const anchored = wide && mode === "pop" && Boolean(anchor);

  useLayoutEffect(() => {
    if (!shown || !anchored || !anchor) {
      setPos(null);
      return;
    }
    const place = () => {
      // a layout that enlarges itself on a big window (--z) enlarges this with it: the anchor is
      // measured in screen pixels, the box is placed in its own
      const z = Number(getComputedStyle(document.documentElement).getPropertyValue("--z")) || 1;
      const r = anchor.getBoundingClientRect();
      const w = Math.min(width * z, window.innerWidth - 32);
      const h = (box.current?.offsetHeight ?? 320) * z;
      let left = r.left + r.width / 2 - w / 2;
      left = Math.max(16, Math.min(left, window.innerWidth - w - 16));
      const below = r.bottom + 12;
      const floor = window.innerHeight - 16;
      const fits = below + h < floor;
      // under the anchor if it fits, else over it if THAT fits; when neither does, stay on the side
      // with more room and slide just far enough to be whole (never jump to the top of the window)
      const above = r.top - 12 - h;
      const top = fits ? below : above >= 16 ? above : floor - below >= r.top - 28 ? Math.max(16, floor - h) : 16;
      const ox = `${Math.round(r.left + r.width / 2 - left)}px`;
      setPos({ left: left / z, top: top / z, origin: `${Math.round(parseFloat(ox) / z)}px ${fits ? "top" : "bottom"}` });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [shown, anchored, anchor, width]);

  useEffect(() => {
    if (!shown) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [shown, onClose]);

  if (!shown) return null;

  const kind = anchored ? "pop" : wide ? "dialog" : "sheet";

  return createPortal(
    <div className="pk" data-kind={kind} data-closing={closing || undefined}>
      <div className="pk-veil" onPointerDown={onClose} />
      <div
        ref={box}
        className="pk-box"
        role="dialog"
        aria-label={label}
        style={
          kind === "pop"
            ? {
                left: pos?.left ?? -9999,
                top: pos?.top ?? -9999,
                width: Math.min(width, window.innerWidth - 32),
                transformOrigin: pos?.origin,
                visibility: pos ? "visible" : "hidden",
              }
            : kind === "dialog"
              ? { width: Math.min(Math.max(width, 440), window.innerWidth - 32) }
              : undefined
        }
      >
        {kind === "sheet" ? (
          <div
            className="pk-grab"
            onPointerDown={(e) => {
              drag.current = { y: e.clientY, at: performance.now() };
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!drag.current || !box.current) return;
              const dy = Math.max(0, e.clientY - drag.current.y);
              box.current.style.translate = `0 ${dy}px`;
              box.current.style.transition = "none";
            }}
            onPointerUp={(e) => {
              if (!drag.current || !box.current) return;
              const dy = e.clientY - drag.current.y;
              const v = dy / Math.max(1, performance.now() - drag.current.at);
              drag.current = null;
              box.current.style.transition = "";
              box.current.style.translate = "";
              if (dy > 90 || v > 0.6) onClose();
            }}
          >
            <i />
          </div>
        ) : null}
        {children}
      </div>
    </div>,
    document.body,
  );
}
