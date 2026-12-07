import { type PointerEvent as RPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { type GpuId, type IndexToday, gpuLabel, usd } from "@embr/client";
import { api, useQuery } from "../lib/data";
import { HOUR_STEPS, HOURS_MAX, HOURS_MIN, type Lock, monthWord, toNum, rateOf } from "./model";
import { Coin, labLogo } from "../brand/Coin";
import { labsOn, useLabs } from "../lib/learn";
import { Outcome } from "./parts";
import { Picker } from "./Picker";
import { Roll } from "./Roll";

type Slot = "month" | "gpu" | "price" | "hours" | "lean" | "trigger";

interface Props {
  lock: Lock;
  gpu: GpuId;
  gpus: GpuId[];
  onGpu: (g: GpuId) => void;
  /** Always give way in place, on any screen (the earlier behaviour, kept to compare). */
  inplace?: boolean;
}

/** A window with a pointer and room for a panel beside the sentence. */
const ROOMY = "(min-width: 900px) and (hover: hover)";
function useRoomy(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const m = matchMedia(ROOMY);
      m.addEventListener("change", fn);
      return () => m.removeEventListener("change", fn);
    },
    () => matchMedia(ROOMY).matches,
    () => true,
  );
}

/**
 * The trade, written as a sentence. The values ARE the controls. Two colour families by meaning:
 * what and when, and your own numbers. The sentence changes with who is speaking (lock.kind); the
 * controls stay the same.
 *
 * How a value is chosen (Dec 6, after checking siphon, hunch and Bleap with him):
 *   with a pointer and room   a small panel opens right under the value (hunch). The sentence stays
 *                             in view and keeps reading true while you choose; nothing under it
 *                             moves; the panel says what it costs, since it covers that line.
 *   on a phone                the sentence gives way to that value's editor in the same card, and
 *                             comes back on Confirm (Bleap's auto-buy). The card stands at the foot
 *                             of the screen, so it grows upward and pushes nothing.
 */
export function Sentence({ lock, gpu, gpus, onGpu, inplace = false }: Props) {
  const [open, setOpen] = useState<Slot | null>(null);
  // the panel keeps showing what it showed while it closes
  const [last, setLast] = useState<Slot | null>(null);
  const refs = useRef<Partial<Record<Slot, HTMLButtonElement | null>>>({});
  const panel = useRoomy() && !inplace;

  useEffect(() => {
    if (open) setLast(open);
  }, [open]);

  // Where the sentence stands in a card that is meant to change shape (a phone: [data-morph]),
  // opening and closing an editor is one continuous move of that card, not a cut.
  const root = useRef<HTMLDivElement>(null);
  const go = (v: Slot | null) => {
    const morphs = !panel && root.current?.closest("[data-morph]") && "startViewTransition" in document && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (morphs) document.startViewTransition(() => flushSync(() => setOpen(v)));
    else setOpen(v);
  };

  // While its panel is open a value keeps at least the width it had, so a shorter number does not
  // pull the rest of the line sideways under the panel.
  useLayoutEffect(() => {
    const el = open && panel ? refs.current[open] : null;
    if (!el) return;
    el.style.minWidth = `${el.offsetWidth}px`;
    return () => {
      el.style.minWidth = "";
    };
  }, [open, panel]);

  // Esc puts the sentence back.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") go(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const chip = (slot: Slot, kind: "ctx" | "num", children: ReactNode, label: string) => (
    <button
      ref={(el) => {
        refs.current[slot] = el;
      }}
      type="button"
      className="say-chip"
      data-cur="Change"
      data-kind={kind}
      data-open={open === slot || undefined}
      aria-haspopup="dialog"
      aria-expanded={open === slot}
      aria-label={label}
      onClick={() => go(open === slot ? null : slot)}
    >
      <span className="say-chip-in">{children}</span>
      <svg className="say-caret" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2.5 4.5 6 8l3.5-3.5" />
      </svg>
    </button>
  );

  const monthFace = (
    <>
      <Glyph d="M5 4.5v2.2M15 4.5v2.2M3.6 9h12.8M5.2 5.8h9.6a1.6 1.6 0 0 1 1.6 1.6v7a1.6 1.6 0 0 1-1.6 1.6H5.2a1.6 1.6 0 0 1-1.6-1.6v-7a1.6 1.6 0 0 1 1.6-1.6Z" />
      {monthWord(lock.series) || "…"}
    </>
  );
  // one month on offer is a fact, not a choice: it reads as a value but opens nothing
  const month =
    lock.months.length > 1 || inplace ? (
      chip("month", "ctx", monthFace, "Month")
    ) : (
      <span className="say-chip" data-kind="ctx" data-fixed="">
        <span className="say-chip-in">{monthFace}</span>
      </span>
    );
  const which = chip(
    "gpu",
    "ctx",
    <>
      <Coin name="nvidia" />
      {gpuLabel(gpu)}
    </>,
    "Chip",
  );
  const price = chip("price", "num", lock.price ? <Roll text={usd(lock.price)} /> : "…", "Price");
  const hours = chip(
    "hours",
    "num",
    <>
      <Glyph d="M10 5.6V10l2.8 1.8M10 3.4a6.6 6.6 0 1 1 0 13.2 6.6 6.6 0 0 1 0-13.2Z" />
      <Roll text={String(lock.hours)} />
    </>,
    "Hours",
  );
  const lean = chip(
    "lean",
    "ctx",
    <>
      <Glyph d={lock.lean === "pricier" ? "M5.5 14.5 14.5 5.5M8 5.5h6.5V12" : "M5.5 5.5l9 9M8 14.5h6.5V8"} />
      {lock.lean}
    </>,
    "Which way",
  );
  const trigger = chip("trigger", "num", <Roll text={usd(lock.trigger)} />, "The price that sets it off");
  const hrs = lock.hours === 1 ? "hour" : "hours";
  // a full stop or comma never starts a line: it stays with the pill it follows
  const tie = (pill: ReactNode, mark: string) => (
    <span className="say-tie">
      {pill}
      {mark}
    </span>
  );

  const editor = (slot: Slot) => (
    <>
          {slot === "month" ? (
            <>
        <PickHead title="Which month?" note="A month is one market. It pays out every day of that month." />
        <ul className="pick-list">
          {lock.months.map((s) => (
            <li key={s.address}>
              <button
                type="button"
                className="pick-row"
                aria-pressed={s.address === lock.series?.address}
                onClick={() => {
                  lock.setSeries(s.address);
                  go(null);
                }}
              >
                <span className="pick-main">
                  <b>{s.monthLabel}</b>
                  <small>
                    {s.n} days{s.status === "upcoming" ? ", not started yet" : s.status === "active" ? `, day ${s.k} of ${s.n}` : ""}
                  </small>
                </span>
                <span className="pick-tag tnum">{usd(rateOf(lock.side, lock.side === "long" ? s.quote.longPrice : s.quote.shortPrice, s) ?? "0")}</span>
              </button>
            </li>
          ))}
        </ul>
            </>
          ) : slot === "gpu" ? (
            <>
        <PickHead title="Which chip?" note="Priced per GPU-hour, from what clouds post today." />
        <ul className="pick-list">
          {gpus.map((g) => (
            <GpuRow
              key={g}
              gpu={g}
              on={g === gpu}
              onPick={() => {
                onGpu(g);
                go(null);
              }}
            />
          ))}
        </ul>
            </>
          ) : slot === "lean" ? (
            <>
        <PickHead title="Which way do you think it goes?" note="You can sell back any time. The most you can lose is what you put in." />
        <ul className="pick-list">
          {(
            [
              ["pricier", "Pricier", "You gain when the month's average price ends up higher."],
              ["cheaper", "Cheaper", "You gain when the month's average price ends up lower."],
            ] as const
          ).map(([key, name, note]) => (
            <li key={key}>
              <button
                type="button"
                className="pick-row"
                aria-pressed={lock.lean === key}
                onClick={() => {
                  lock.setLean(key);
                  go(null);
                }}
              >
                <span className="pick-main">
                  <b>{name}</b>
                  <small>{note}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
            </>
          ) : slot === "trigger" ? (
            <>
        <PickHead
          title="Which price sets it off?"
          note="Nothing is bought until the daily price goes above this. Anything not used in 30 days comes back to you."
        />
        <TriggerField value={lock.trigger} onValue={lock.setTrigger} />
            </>
          ) : slot === "price" ? (
            <>
        <PickHead
          title={lock.side === "long" ? "The best price on offer" : "The best rate on offer"}
          note={
            lock.side === "long"
              ? "What sellers ask right now, and how your hours fill. Press a price to make it yours."
              : "What is on offer right now, best first, and how your hours fill. Press a rate to make it yours."
          }
        />
        <ul className="pick-ladder">
          {(lock.book?.asks ?? []).slice(0, 5).map((a, i) => {
            const filled = fillShare(lock, i);
            const rate = usd(rateOf(lock.side, a.price, lock.series) ?? "0");
            // a row is a price you can make yours (his ask, Dec 7): the most you pay; pressed again, it lets go
            const mine = lock.cap === a.price;
            return (
              <li key={a.price} data-used={filled > 0 || undefined}>
                <button
                  type="button"
                  data-cur={mine ? "Undo" : "Set"}
                  aria-pressed={mine}
                  aria-label={mine ? `${rate} is your price. Press to take the best on offer again` : `Make ${rate} your price`}
                  onClick={() => lock.setCap(mine ? null : a.price)}
                >
                  <span className="tnum">{rate}</span>
                  <span className="pick-bar">
                    <i style={{ scale: `${filled} 1` }} />
                  </span>
                  <small className="tnum">{Math.round(toNum(a.size))} h</small>
                </button>
              </li>
            );
          })}
        </ul>
        {/* a price of your own can also come from Pro's ticket and be none of these rows: one way back */}
        {lock.cap !== null ? (
          <button type="button" className="pick-reset" onClick={() => lock.setCap(null)}>
            Back to the best {lock.side === "long" ? "price" : "rate"} on offer
          </button>
        ) : null}
            </>
          ) : (
            <>
        <PickHead title="How many GPU-hours?" note="One GPU running all month is about 730 hours." />
        <HoursField hours={lock.hours} onHours={lock.setHours} />
            </>
          )}
    </>
  );

  return (
    <div className="say" ref={root} data-busy={lock.settling || undefined}>
        <p className="say-line" key={lock.kind} hidden={open !== null && !panel}>
          {/* the three locks share one skeleton; the view names its month first (the Dec 6 wording study) */}
          {/* a price of your own does not change these words: the pill shows it, the line under says it waits */}
          {lock.kind === "income" ? (
            <>
              Lock my {month} {which} income at {price} for {hours} {hrs}.
            </>
          ) : lock.kind === "view" ? (
            <>
              I think {month} {which} gets {tie(lean, ".")}{" "}
              <span className="say-part">
                Back {hours} {hrs} at {tie(price, ".")}
              </span>
            </>
          ) : lock.kind === "if" ? (
            <>
              If {which} passes {tie(trigger, ",")} lock my {month} cost for {hours} {hrs}.
            </>
          ) : (
            <>
              Lock my {month} {which} cost at {price} for {hours} {hrs}.
            </>
          )}
        </p>

      {open && !panel ? (
        <div className="say-edit" key={open}>
          {editor(open)}
          {/* the sentence is out of sight while you choose, so the editor says what it costs */}
          {inplace ? null : (
            <div className="say-edit-foot">
              <Outcome lock={lock} />
            </div>
          )}
          <button type="button" className="pill say-done" data-kind="soft" onClick={() => go(null)}>
            {inplace ? "Done" : "Confirm"}
          </button>
        </div>
      ) : null}
      {panel ? (
        <Picker open={open !== null} onClose={() => setOpen(null)} anchor={(open ?? last) ? (refs.current[(open ?? last)!] ?? null) : null} label="Choose a value" width={392}>
          {(open ?? last) ? (
            <div className="say-pop" key={open ?? last}>
              {editor((open ?? last)!)}
              {/* the panel stands on the line that says what this costs, so it says it itself */}
              <footer className="say-pop-foot">
                <Outcome lock={lock} />
              </footer>
            </div>
          ) : null}
        </Picker>
      ) : null}
    </div>
  );
}

/** The trigger price, moved in five-cent steps. */
function TriggerField({ value, onValue }: { value: string; onValue: (micro: string) => void }) {
  const step = (by: bigint) => {
    const next = BigInt(value) + by;
    if (next > 0n) onValue(next.toString());
  };
  return (
    <div className="trig">
      <button type="button" className="disc" aria-label="Five cents lower" onClick={() => step(-50_000n)}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 10h10" />
        </svg>
      </button>
      <span className="trig-value tnum">
        <Roll text={usd(value)} />
      </span>
      <button type="button" className="disc" aria-label="Five cents higher" onClick={() => step(50_000n)}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 10h10M10 5v10" />
        </svg>
      </button>
    </div>
  );
}

/** A small line drawing set before a value, the way a coin sits before a chip. */
function Glyph({ d }: { d: string }) {
  return (
    <svg className="say-glyph" viewBox="0 0 20 20" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function PickHead({ title, note }: { title: string; note: string }) {
  return (
    <header className="pick-head">
      <h3>{title}</h3>
      <p>{note}</p>
    </header>
  );
}

function GpuRow({ gpu, on, onPick }: { gpu: GpuId; on: boolean; onPick: () => void }) {
  const today = useQuery<IndexToday>(`index:today:${gpu}`, () => api.indexToday(gpu));
  // Someone who knows the models but not the chips can pick by who runs on each one.
  const labs = labsOn(useLabs(), gpu);
  return (
    <li>
      <button type="button" className="pick-row" aria-pressed={on} onClick={onPick}>
        <span className="pick-main">
          <b>{gpuLabel(gpu)}</b>
          {labs.length ? (
            <small className="pick-labs">
              <span className="coins">
                {labs.map((l) => {
                  const logo = labLogo(l.lab);
                  return logo ? <Coin key={l.lab} name={logo} /> : null;
                })}
              </span>
              {labs.map((l) => l.displayName).join(", ")} run on it
            </small>
          ) : (
            <small>per GPU-hour today</small>
          )}
        </span>
        <span className="pick-tag tnum">{today.data ? usd(today.data.value) : "…"}</span>
      </button>
    </li>
  );
}

/** How much of ladder level i this lock would use, 0 to 1. Drawing only. */
function fillShare(lock: Lock, i: number): number {
  const asks = lock.book?.asks ?? [];
  // with a price of your own, nothing dearer than it is bought
  const cap = lock.cap === null ? null : BigInt(lock.cap);
  let left = lock.hours;
  for (let k = 0; k < asks.length; k++) {
    if (cap !== null && BigInt(asks[k]!.price) > cap) return 0;
    const size = toNum(asks[k]!.size);
    const take = Math.min(left, size);
    if (k === i) return size > 0 ? take / size : 0;
    left -= take;
    if (left <= 0) return 0;
  }
  return 0;
}

/* The slider reads on a curve, so small locks get as much thumb room as big ones. */
const toT = (h: number) => Math.log(h / HOURS_MIN) / Math.log(HOURS_MAX / HOURS_MIN);
const fromT = (t: number) => {
  const raw = HOURS_MIN * (HOURS_MAX / HOURS_MIN) ** Math.max(0, Math.min(1, t));
  const step = raw < 20 ? 1 : raw < 100 ? 5 : raw < 400 ? 10 : 50;
  return Math.max(HOURS_MIN, Math.min(HOURS_MAX, Math.round(raw / step) * step));
};

function HoursField({ hours, onHours }: { hours: number; onHours: (h: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return;
    onHours(fromT((e.clientX - r.left - 30) / (r.width - 60)));
  };
  const t = toT(hours);
  return (
    <div className="hrs">
      <label className="hrs-field">
        <input
          className="tnum"
          inputMode="numeric"
          autoCorrect="off"
          aria-label="Hours"
          value={draft ?? String(hours)}
          onChange={(e) => {
            // The field may be empty while typing; the sentence keeps its last real number.
            const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
            const n = Number(digits);
            setDraft(digits === "" ? "" : String(Math.min(n, HOURS_MAX)));
            if (n >= HOURS_MIN) onHours(n);
          }}
          onBlur={() => setDraft(null)}
        />
        <span>hours</span>
        <em>type or drag</em>
      </label>
      <div
        ref={track}
        className="hrs-track"
        data-held={held || undefined}
        role="slider"
        tabIndex={0}
        aria-label="Hours"
        aria-valuemin={HOURS_MIN}
        aria-valuemax={HOURS_MAX}
        aria-valuenow={hours}
        onKeyDown={(e) => {
          const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
          if (!dir) return;
          e.preventDefault();
          // at the low end one step along the track rounds back to the same hour: walk on until it moves
          let next = hours;
          for (let k = 1; k <= 12 && next === hours; k++) next = fromT(t + dir * 0.03 * k);
          if (next !== hours) onHours(next);
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setHeld(true);
          move(e);
        }}
        onPointerMove={(e) => {
          if (held) move(e);
        }}
        onPointerUp={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
      >
        <i className="hrs-fill" style={{ width: `calc(60px + (100% - 60px) * ${t})` }}>
          <b>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6 4 2.5 8 6 12M10 4l3.5 4-3.5 4" />
            </svg>
          </b>
        </i>
      </div>
      <div className="hrs-steps">
        {HOUR_STEPS.map((h) => (
          <button
            key={h}
            type="button"
            className="tnum"
            aria-pressed={h === hours}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onHours(h)}
          >
            {h}
          </button>
        ))}
      </div>
    </div>
  );
}
