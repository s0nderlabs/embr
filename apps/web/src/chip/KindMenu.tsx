import { useId, useState } from "react";
import { KINDS, type Kind, type Lock } from "./model";

/*
  The menu of what a sentence can do, after hunch's strategy menu: one row per thing, a small mark,
  the plain words, and a tiny drawing of what you get against where the price ends. The row you
  are on is the one light object in the menu.

  The drawings read left to right as "the price ends lower ... higher", and up and down as "you
  get more ... less", around a dotted line where you get nothing either way. They say the shape
  only; the real figures are on the chart.
*/

const ICONS: Record<Kind, string> = {
  // a padlock: lock what you pay
  cost: "M5 8.5h8a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 14v-4A1.5 1.5 0 0 1 5 8.5ZM6 8.5V6.2a3 3 0 0 1 6 0v2.3",
  // a chip with its pins: the machines you own
  income: "M6 5.5h6a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5H6a.5.5 0 0 1-.5-.5V6a.5.5 0 0 1 .5-.5ZM7.5 2.5v3M10.5 2.5v3M7.5 12.5v3M10.5 12.5v3M2.5 7.5h3M2.5 10.5h3M12.5 7.5h3M12.5 10.5h3",
  // an eye: a view
  view: "M2.5 9s2.4-4.3 6.5-4.3S15.5 9 15.5 9s-2.4 4.3-6.5 4.3S2.5 9 2.5 9ZM9 10.9a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8Z",
  // a clock: wait for a price
  if: "M9 15.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM9 5.6V9l2.3 1.5",
};

export function KindIcon({ kind }: { kind: Kind }) {
  return (
    <svg className="km-ico" viewBox="0 0 18 18" aria-hidden="true">
      <path d={ICONS[kind]} />
    </svg>
  );
}

/**
 * What you get, against where the price ends (after hunch's, measured: 52 by 24, drawn in a 100 by
 * 26 box with "nothing either way" at y 15). The market pays inside a floor and a ceiling, so each
 * shape is flat, then slopes, then flat again: that is the true shape, not a decoration. Green and
 * a soft green field where you gain, red where you lose.
 */
const SHAPES: Record<Kind, { line: string; faint?: string }> = {
  cost: { line: "0,22 32,22 68,6 100,6" }, // pays when the month ends pricier than your lock
  income: { line: "0,6 32,6 68,22 100,22" }, // pays when it ends cheaper
  view: { line: "0,22 32,22 68,6 100,6", faint: "0,6 32,6 68,22 100,22" }, // either way, the one you pick
  if: { line: "0,15 38,15 68,6 100,6" }, // nothing until the price gets there, then it locks
};

function Spark({ kind }: { kind: Kind }) {
  const s = SHAPES[kind];
  const id = useId();
  return (
    <svg className="km-spark" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id={`${id}u`}>
          <rect width="100" height="15" />
        </clipPath>
        <clipPath id={`${id}d`}>
          <rect y="15" width="100" height="11" />
        </clipPath>
      </defs>
      <line className="km-zero" x2="100" y1="15" y2="15" />
      {s.faint ? <polyline className="km-faint" points={s.faint} /> : null}
      <g clipPath={`url(#${id}u)`}>
        <polygon className="km-gain" points={`0,15 ${s.line} 100,15`} />
        <polyline className="km-up" points={s.line} />
      </g>
      <g clipPath={`url(#${id}d)`}>
        <polygon className="km-loss" points={`0,15 ${s.line} 100,15`} />
        <polyline className="km-dn" points={s.line} />
      </g>
    </svg>
  );
}

/** Two short columns, as hunch sets its menu: what locks a price now, and the other two ways in. */
const COLUMNS: { head: string; keys: Kind[] }[] = [
  { head: "Lock", keys: ["cost", "income"] },
  { head: "More", keys: ["if", "view"] },
];

export function KindMenu({ lock, onDone }: { lock: Lock; onDone: () => void }) {
  const kinds = KINDS;
  // the one line of explanation at the foot says the row under the pointer, else the one you are on
  const [over, setOver] = useState<Kind | null>(null);
  const said = kinds.find((k) => k.key === (over ?? lock.kind))!;
  return (
    <div className="km" onMouseLeave={() => setOver(null)}>
      <div className="km-cols">
        {COLUMNS.map((col) => (
          <div key={col.head} className="km-col">
            <p className="km-head">{col.head}</p>
            <ul>
              {col.keys.map((key) => {
                const k = kinds.find((x) => x.key === key)!;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="km-row"
                      aria-pressed={lock.kind === key}
                      onMouseEnter={() => setOver(key)}
                      onFocus={() => setOver(key)}
                      onBlur={() => setOver(null)}
                      onClick={() => {
                        lock.setKind(key);
                        onDone();
                      }}
                    >
                      <span className="km-disc">
                        <KindIcon kind={key} />
                      </span>
                      <b>{k.tab}</b>
                      <Spark kind={key} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <p className="km-said" key={said.key}>
        <span className="km-disc">
          <KindIcon kind={said.key} />
        </span>
        <span>
          <b>{said.tab}</b>
          <small>{said.who}</small>
        </span>
      </p>
    </div>
  );
}
