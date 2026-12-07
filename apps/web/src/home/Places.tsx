import { type CSSProperties, useState, useEffect, useRef } from "react";
import { type GpuId, type HistoryPoint, type IndexHistory, type IndexToday, type LearnLab, type NewsItem, type RealGpuId, gpuLabel, realGpuOf, usd } from "@embr/client";
import { Coin, type LogoName, labLogo, makerLogo, namedLogo } from "../brand/Coin";
import { Picker } from "../chip/Picker";
import { api, useQuery } from "../lib/data";
import { useThumb } from "../lib/thumb";
import { elsewhere, tradable, useLabFacts, useLabs, useNews, useUpdated } from "../lib/learn";

/*
  The two places beside the sentence: who runs on what, and the news.

  Why they are places and not tiles under the sentence (decided Dec 6 with him): the first screen
  is the sentence and the price line and nothing else; a row of tiles under them made it a
  dashboard again. Each of these is one tap away in the dock, has the whole window, and leads back
  to the sentence: every chip named here is a button that takes you to it.

  Context only. Nothing here says a lab doing well moves a chip's price, and every line carries
  where it came from.
*/

interface PlaceProps {
  /** The chip in the sentence right now: it is ringed wherever it is named. */
  gpu: GpuId;
  gpus: GpuId[];
  onGpu: (g: GpuId) => void;
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
/** "Dec 7, 2026", from a plain date. */
function longDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
/** When something was last checked, in the reader's own time: "today 01:22", "yesterday 21:07", else "Dec 5". */
function sinceWord(isoTime: string): string {
  const at = new Date(isoTime);
  if (Number.isNaN(at.getTime())) return shortDate(isoTime);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(at)) / 86_400_000);
  const clock = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `today ${clock}`;
  if (days === 1) return `yesterday ${clock}`;
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const Out = () => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M3.5 8.5l5-5M4.5 3.5h4v4" />
  </svg>
);

/**
 * A chip named on one of these pages. Tapping it chooses that chip HERE: the page stays, and
 * everything on it that is about the chip follows (who runs on it, the price line). It used to
 * throw you back to the sentence, which made these pages feel like one big way out (his note,
 * Dec 6). The sentence keeps the same chip, so nothing is lost; the way back is the dock.
 */
function ChipGo({ gpu, onGpu, price = false, on = false }: { gpu: RealGpuId; onGpu: (g: GpuId) => void; price?: boolean; on?: boolean }) {
  const today = useQuery<IndexToday>(price ? `index:today:${gpu}` : null, () => api.indexToday(gpu));
  return (
    <button type="button" className="hm-chipgo" data-on={on || undefined} aria-pressed={on} aria-label={`${gpuLabel(gpu)}: show it here`} onClick={() => onGpu(gpu)}>
      <b>{gpuLabel(gpu)}</b>
      {price ? <span className="tnum">{today.data ? usd(today.data.value) : "…"}</span> : null}
    </button>
  );
}

/** The chips a lab runs on that are not listed here, named at one level: maker and family. */
function otherChips(lab: LearnLab): string {
  const names = [...new Set(elsewhere(lab).map((n) => n.replace(/^NVIDIA\b/, "Nvidia")))].filter((n) => !/GPUs?$/i.test(n));
  return names.slice(0, 2).join(", ");
}

/* ---- who runs on what ------------------------------------------------------ */

/** A company named in the data, as its mark where one is on hand, else a house (their own site) or its first letter. */
interface Named {
  name: string;
  logo: LogoName | null;
  own: boolean;
}
function cloudMark(raw: string): Named {
  const name = raw.replace(/\s*\(.*\)$/, "");
  const own = /\bown\b/i.test(raw);
  const logo: LogoName | null = /aws|amazon/i.test(raw)
    ? "aws"
    : /google/i.test(raw)
      ? "google"
      : /azure|microsoft/i.test(raw)
        ? "microsoft"
        : /alibaba/i.test(raw)
          ? "alibabacloud"
          : /spacex/i.test(raw)
          ? "spacex"
          : /nvidia/i.test(raw)
            ? "nvidia"
            : null;
  return { name, logo, own };
}
/** Where a chip runs, as places that can be named: a source that does not say ("Not published") is not a place. */
const placesOf = (c: { clouds: string[] }) => c.clouds.filter((x) => !/^not published$/i.test(x.trim()));
function chipMaker(chip: string): Named {
  const logo = makerLogo(chip) ?? (/tpu/i.test(chip) ? "google" : /trainium/i.test(chip) ? "aws" : null);
  return { name: logo === "nvidia" ? "Nvidia" : logo === "google" ? "Google" : logo === "aws" ? "AWS" : logo === "huawei" ? "Huawei" : logo === "alibaba" ? "Alibaba" : chip.split(" ")[0]!, logo, own: false };
}
const once = (xs: Named[]) => xs.filter((x, i) => xs.findIndex((y) => y.name === x.name) === i);
/** For one short row that mixes makers and places: a mark is shown once, whoever it stands for twice. */
const onceByMark = (xs: Named[]) => xs.filter((x, i) => xs.findIndex((y) => (y.logo ?? y.name) === (x.logo ?? x.name)) === i);
const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** A short row of marks, each named for a pointer and a screen reader. */
function Marks({ of }: { of: Named[] }) {
  return (
    <span className="hm-marks">
      {of.map((m) => (
        <span key={m.name} className="hm-mk" title={m.name} role="img" aria-label={m.name}>
          {m.logo ? (
            <Coin name={m.logo} />
          ) : m.own ? (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.8 7.4 8 3l5.2 4.4M4.2 6.6v6h7.6v-6M6.8 12.6V9.4h2.4v3.2" />
            </svg>
          ) : (
            <i aria-hidden="true">{m.name.charAt(0).toUpperCase()}</i>
          )}
        </span>
      ))}
    </span>
  );
}

const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

function PriceToday({ gpu }: { gpu: RealGpuId }) {
  const today = useQuery<IndexToday>(`index:today:${gpu}`, () => api.indexToday(gpu));
  return <>{today.data ? `${usd(today.data.value)} an hour today` : "…"}</>;
}

/**
 * A lab opened (his asks, Dec 6: "when i click into claude or anthropic it gives info about what's
 * this", then "not just what it runs on but explaining what's this company is, what's the model").
 * Built after two references looked at live: a stock app's "About" block (two sentences, then a
 * small grid of facts: founded, based in, led by) and a model directory's lab page (the models as
 * rows, each with its date). Left: who it is and what it makes. Right: what it runs on, each line
 * with where it was reported.
 */
function LabSheet({ lab, gpus }: { lab: LearnLab; gpus: GpuId[] }) {
  const logo = labLogo(lab.lab);
  const facts = useLabFacts();
  const me = facts?.of(lab.lab);
  const makers = once(lab.chips.map((c) => chipMaker(c.chip)));
  const where = once(lab.chips.flatMap((c) => placesOf(c).map(cloudMark)));
  // the chips you can lock here first, then the rest, each newest first
  const rows = [...lab.chips].sort((a, b) => Number(b.gpuId !== null) - Number(a.gpuId !== null) || b.asOf.localeCompare(a.asOf));
  return (
    <div className="labx">
      <div className="labx-who">
        <header>
          {logo ? <Coin name={logo} className="labx-logo" /> : null}
          <div>
            <h3>{lab.displayName}</h3>
            <p>{lab.lab === lab.displayName ? "AI lab" : `Made by ${lab.lab}`}</p>
          </div>
        </header>
        {me ? (
          <>
            <p className="labx-about">{me.about}</p>
            <dl className="labx-facts">
              <div>
                <dt>Founded</dt>
                <dd>{me.founded}</dd>
              </div>
              <div>
                <dt>Based in</dt>
                <dd>{me.based}</dd>
              </div>
              <div>
                <dt>Led by</dt>
                <dd>{me.ledBy}</dd>
              </div>
              <div>
                <dt>People</dt>
                <dd>{me.people}</dd>
              </div>
            </dl>
            <p className="labx-label">Its newest models</p>
            <ol className="labx-models">
              {me.models.map((m, i) => (
                <li key={m.name} data-new={i === 0 ? "" : undefined}>
                  <b>{m.name}</b>
                  {i === 0 ? <em>Newest</em> : null}
                  <span>{m.out}</span>
                </li>
              ))}
            </ol>
            <p className="labx-foot">
              Read {longDate(facts!.asOf)} on{" "}
              {me.sources.map((x, i) => (
                <span key={x.url}>
                  {i ? " and " : ""}
                  <a href={x.url} target="_blank" rel="noreferrer">
                    {x.name}
                  </a>
                </span>
              ))}
              .{" "}
              <a href={`https://${me.site}`} target="_blank" rel="noreferrer">
                {me.site}
              </a>
            </p>
          </>
        ) : null}
      </div>
      <div className="labx-runs">
        <p className="labx-label">What it runs on</p>
        <p className="labx-sum">
          Chips from {list(makers.map((m) => m.name))}
          {where.length ? `, in ${where.length} ${where.length === 1 ? "place" : "places"}.` : ". Where they run is not published."}
        </p>
        <ul>
          {rows.map((c, i) => {
            const here = c.gpuId !== null && gpus.includes(c.gpuId);
            return (
              <li key={`${c.chip}:${i}`}>
                <a href={c.sourceUrl} target="_blank" rel="noreferrer" title={`${c.source}, ${monthYear(c.asOf)}`}>
                  <Marks of={[chipMaker(c.chip)]} />
                  <span className="labx-main">
                    <b>{here ? c.chip.replace(/^NVIDIA\b/, "Nvidia") : c.chip.replace(/^NVIDIA\b/, "Nvidia").replace(/\s*\(.*\)$/, "")}</b>
                    <small>
                      {here ? (
                        <>
                          <PriceToday gpu={c.gpuId!} /> ·{" "}
                        </>
                      ) : null}
                      {placesOf(c).length
                        ? `in ${list(placesOf(c).map((x) => x.replace(/\s*\(.*\)$/, "").replace(/^Own\b/, "its own")))}`
                        : "where it runs is not published"}
                    </small>
                  </span>
                  <span className="labx-known" data-some={c.confidence === "confirmed" ? undefined : ""}>
                    <span>
                      <i aria-hidden="true" />
                      {c.confidence === "confirmed" ? "Confirmed" : "Reported"}
                    </span>
                    <small>{monthYear(c.asOf)}</small>
                  </span>
                  <i className="hm-out">
                    <Out />
                  </i>
                </a>
              </li>
            );
          })}
        </ul>
        <p className="labx-foot">Each line opens where it was reported.</p>
      </div>
    </div>
  );
}

/** What is known about one lab, beyond the chips you can lock: who makes its chips, where they run, how it is known. */
function LabFacts({ lab }: { lab: LearnLab }) {
  const makers = once(lab.chips.map((c) => chipMaker(c.chip)));
  const where = once(lab.chips.flatMap((c) => placesOf(c).map(cloudMark)));
  const reported = lab.chips.filter((c) => c.confidence !== "confirmed").length;
  const newest = lab.chips.map((c) => c.asOf).sort().at(-1);
  return (
    <>
      <dl className="hm-labfacts">
        <div>
          <dt>Chips from</dt>
          <dd>
            <Marks of={makers} />
          </dd>
        </div>
        <div>
          <dt>Runs in</dt>
          <dd>{where.length ? <Marks of={where} /> : <span className="hm-nomark">Not published</span>}</dd>
        </div>
      </dl>
      <p className="hm-labknown" data-some={reported ? "" : undefined}>
        <i aria-hidden="true" />
        {reported ? `${lab.chips.length - reported} confirmed, ${reported} reported` : "Confirmed"}
        {newest ? <span>{monthYear(newest)}</span> : null}
      </p>
    </>
  );
}

export function LabsPage({ gpu, gpus, onGpu }: PlaceProps) {
  const now = realGpuOf(gpu);
  const labs = useLabs();
  useLabFacts();
  const [sheet, setSheet] = useState<LearnLab | null>(null);
  const [open, setOpen] = useState(false);
  const chipsOf = (l: LearnLab) => tradable(l).filter((c) => gpus.includes(c));
  const here = labs.filter((l) => chipsOf(l).length > 0);
  const away = labs.filter((l) => chipsOf(l).length === 0);
  const updated = useUpdated();
  const checked = updated?.whoRunsOnWhat ?? labs.flatMap((l) => l.chips.map((c) => c.asOf)).sort().at(-1);
  // the labs that run on the chip chosen here: they stay lit, the rest step back
  const onIt = here.filter((l) => chipsOf(l).includes(now as RealGpuId));
  const show = (l: LearnLab) => {
    setSheet(l);
    setOpen(true);
  };
  return (
    <div className="hm-page hm-place">
      <header className="hm-hero hm-hero-split">
        <div>
          <p className="hm-label">{checked ? `Checked ${shortDate(checked)}` : " "}</p>
          <h1>Who runs on what</h1>
        </div>
        {/* the chips you can lock here, once, with what an hour costs today */}
        <div className="hm-today-chips">
          <p className="hm-label">
            {onIt.length} of {here.length} run on {gpuLabel(now)}. An hour of it today:
          </p>
          <div className="hm-chipgos">
            {gpus
              .filter((g): g is RealGpuId => !g.startsWith("d"))
              .map((g) => (
                <ChipGo key={g} gpu={g} onGpu={onGpu} price on={g === now} />
              ))}
          </div>
        </div>
      </header>
      <ul className="hm-labgrid">
        {here.map((l) => {
          const logo = labLogo(l.lab);
          return (
            <li key={l.lab} className="hm-tile hm-labtile" data-off={onIt.includes(l) ? undefined : ""}>
              <header>
                {logo ? <Coin name={logo} /> : null}
              </header>
              <h2>
                <button type="button" className="hm-labopen" data-cur="Open" aria-label={`${l.displayName}: who it is and what it runs on`} onClick={() => show(l)}>
                  {l.displayName}
                </button>
              </h2>
              <p className="hm-maker">{l.lab === l.displayName ? " " : l.lab}</p>
              <div className="hm-chipgos">
                {chipsOf(l).map((c) => (
                  <ChipGo key={c} gpu={c} onGpu={onGpu} on={c === now} />
                ))}
              </div>
              <LabFacts lab={l} />
            </li>
          );
        })}
      </ul>
      {away.length ? (
        <>
          <p className="hm-rowlabel">On chips you cannot lock here yet</p>
          {/* never more than three in a row (two on a narrower window): six across left no room for a name beside its marks */}
          <ul className="hm-labgrid is-away" style={{ "--n": Math.min(away.length, 3), "--n2": Math.min(away.length, 2) } as React.CSSProperties}>
            {away.map((l) => {
              const logo = labLogo(l.lab);
              return (
                <li key={l.lab} className="hm-tile hm-labrow">
                  {logo ? <Coin name={logo} /> : null}
                  <div>
                    <h2>
                      <button type="button" className="hm-labopen" data-cur="Open" aria-label={`${l.displayName}: who it is and what it runs on`} onClick={() => show(l)}>
                        {l.displayName}
                      </button>
                    </h2>
                    <p>{otherChips(l)}</p>
                  </div>
                  <Marks of={onceByMark([...l.chips.map((c) => chipMaker(c.chip)), ...l.chips.flatMap((c) => placesOf(c).map(cloudMark))])} />
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      <Picker open={open} onClose={() => setOpen(false)} mode="sheet" label={sheet ? `About ${sheet.displayName}` : "About"} width={940}>
        {sheet ? <LabSheet lab={sheet} gpus={gpus} /> : null}
      </Picker>
    </div>
  );
}

/* ---- the news --------------------------------------------------------------- */

/**
 * A story's own picture (his yes, Dec 7): the publisher's, linked from their site, never copied.
 * It sits small beside the summary, so a story without one (or one that fails to load) is simply
 * a tile without a picture: three of today's stories in a row do not all have one.
 */
function StoryPic({ story }: { story: NewsItem }) {
  const [gone, setGone] = useState(false);
  if (!story.image || gone) return null;
  return (
    <span className="hm-story-pic" aria-hidden="true">
      <img src={story.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={(e) => e.currentTarget.setAttribute("data-in", "")} onError={() => setGone(true)} />
    </span>
  );
}

/**
 * The small mark beside where a story ran: the publisher's own mark where one is on hand, else the
 * first letter of its name. (It used to be the mark of the company the headline names; standing
 * beside the publisher's name, that read as the publisher's.)
 */
function Mark({ source }: { source: string }) {
  const logo = namedLogo(source);
  if (logo) return <Coin name={logo} className="hm-mark" />;
  return (
    <i className="hm-mark hm-mark-letter" aria-hidden="true">
      {source.trim().charAt(0).toUpperCase()}
    </i>
  );
}

const stamp = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * The news against the price, as rows that share one month from left to right (his note, Dec 6:
 * three lines laid over each other "i couldn't even understand"). Each chip is its own row: its
 * name and today's price, its line, how far it moved. Under them one row for the stories: a dot
 * on each day one ran, with a hairline up through the prices on that day. It says when, not why.
 */
function NewsLine({
  lines,
  view,
  onView,
  stories,
  gpus,
  hot,
  onHot,
}: {
  /** the past month of every chip listed here, by chip */
  lines: { gpu: GpuId; points: HistoryPoint[] }[];
  view: "all" | GpuId;
  onView: (v: "all" | GpuId) => void;
  stories: NewsItem[];
  gpus: GpuId[];
  hot: string | null;
  onHot: (date: string | null) => void;
}) {
  const all = view === "all";
  const shown = lines.filter((l) => (all || l.gpu === view) && l.points.length > 1);
  if (!shown.length) return <section className="hm-tile hm-newsline" aria-busy="true" />;
  // every row is placed by date, on one month that runs from the earliest day held to the latest
  const from = Math.min(...shown.map((l) => stamp(l.points[0]!.date)));
  const to = Math.max(...shown.map((l) => stamp(l.points.at(-1)!.date)));
  const at = (iso: string) => ((stamp(iso) - from) / (to - from || 1)) * 100;
  const num = (p: HistoryPoint) => Number(p.value) / 1_000_000;
  const rows = shown.map((l) => {
    const vals = l.points.map(num);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = (hi - lo || 1) * 0.1;
    const y = (v: number) => 100 - ((v - (lo - pad)) / (hi - lo + pad * 2)) * 100;
    // one price a day: the line holds flat through each day, then steps
    let d = `M${at(l.points[0]!.date).toFixed(2)} ${y(vals[0]!).toFixed(2)}`;
    for (let k = 1; k < vals.length; k++) d += ` H${at(l.points[k]!.date).toFixed(2)} V${y(vals[k]!).toFixed(2)}`;
    return { gpu: l.gpu, d, last: l.points.at(-1)!.value, change: vals.at(-1)! / vals[0]! - 1 };
  });
  const name = all ? "" : realGpuOf(view as GpuId);
  // the days a story ran, with how many and whether any is about the chip shown (any listed chip, for all)
  const days = new Map<string, { n: number; mine: boolean }>();
  for (const s of stories) {
    const d = days.get(s.date) ?? { n: 0, mine: false };
    days.set(s.date, { n: d.n + 1, mine: d.mine || (all ? s.gpus.length > 0 : s.gpus.includes(name as RealGpuId)) });
  }
  const pins = [...days].flatMap(([date, d]) => (stamp(date) >= from && stamp(date) <= to ? [{ date, ...d, left: at(date) }] : []));
  const lit = pins.find((p) => p.date === hot);
  const pct = (v: number) => `${v >= 0 ? "+" : "\u2212"}${Math.abs(v * 100).toFixed(1)}%`;
  const first = new Date(from).toISOString().slice(0, 10);
  const chipsRef = useThumb<HTMLDivElement>(view);
  return (
    <section className="hm-tile hm-newsline" data-all={all || undefined} aria-label="The price over the past month, and the days a story ran">
      <header>
        <div ref={chipsRef} className="hm-nl-chips" role="group" aria-label="Chip">
          <button type="button" aria-pressed={all} onClick={() => onView("all")}>
            All
          </button>
          {gpus.map((g) => (
            <button key={g} type="button" aria-pressed={g === view} onClick={() => onView(g)}>
              {gpuLabel(g)}
            </button>
          ))}
        </div>
        <p className="hm-nl-now tnum">
          {lit ? (
            <>
              <b>{shortDate(lit.date)}</b> · {lit.n} {lit.n === 1 ? "story" : "stories"}
            </>
          ) : (
            "The price over the past month. Each dot is a day a story ran."
          )}
        </p>
      </header>
      <div className="hm-nl-rows">
        {/* one hairline per story day, up through every price row */}
        <div className="hm-nl-guides" aria-hidden="true">
          {pins.map((p) => (
            <i key={p.date} data-hot={p.date === hot || undefined} style={{ left: `${p.left}%` }} />
          ))}
        </div>
        {rows.map((r) => {
          const inner = (
            <>
              <span className="hm-nl-name">
                <b>{gpuLabel(r.gpu)}</b>
                <span className="tnum">{usd(r.last)}</span>
              </span>
              <span className="hm-nl-spark">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <path className="hm-nl-path" d={r.d} />
                </svg>
              </span>
              <span className="hm-nl-chg tnum">{pct(r.change)}</span>
            </>
          );
          return all ? (
            <button key={r.gpu} type="button" className="hm-nl-row" aria-label={`${gpuLabel(r.gpu)}: ${usd(r.last)} an hour today, ${pct(r.change)} over the month. Show it alone`} onClick={() => onView(r.gpu)}>
              {inner}
            </button>
          ) : (
            <div key={r.gpu} className="hm-nl-row" data-big="">
              {inner}
            </div>
          );
        })}
        <div className="hm-nl-row hm-nl-stories">
          <span className="hm-nl-name">
            <b>Stories</b>
          </span>
          <span className="hm-nl-spark">
            {pins.map((p) => (
              <button
                key={p.date}
                type="button"
                className="hm-nl-pin"
                data-mine={p.mine || undefined}
                data-hot={p.date === hot || undefined}
                data-many={p.n > 1 || undefined}
                style={{ left: `${p.left}%`, "--at": p.left } as CSSProperties}
                aria-label={`${shortDate(p.date)}: ${p.n} ${p.n === 1 ? "story" : "stories"}`}
                onMouseEnter={() => onHot(p.date)}
                onMouseLeave={() => onHot(null)}
                onFocus={() => onHot(p.date)}
                onBlur={() => onHot(null)}
              >
                {p.n > 1 ? p.n : null}
              </button>
            ))}
          </span>
          <span className="hm-nl-chg tnum">{stories.length}</span>
        </div>
      </div>
      <footer>
        <span className="hm-nl-axis">
          <span>{shortDate(first)}</span>
          <span className="hm-nl-key">
            <i data-mine="" /> {all ? "about a chip you can lock here" : `about ${gpuLabel(view as GpuId)}`}
            <i /> other compute news
          </span>
          <span>Today</span>
        </span>
      </footer>
    </section>
  );
}

/** A source's name without the bracketed note some carry ("Benzinga (citing The Information)"). */
const shortSource = (source: string) => source.replace(/\s*\(.*\)$/, "");

/**
 * A story opened inside the app (his ask, Dec 7: "do that small story sheet"). It never holds the
 * article: the page shows our one line, the publisher's own picture, the chips the story is about
 * with today's price, and one button that goes to the publisher. Reading happens there.
 */
function StorySheet({ story, about, onGpu }: { story: NewsItem; about: RealGpuId[]; onGpu: (g: GpuId) => void }) {
  const [gone, setGone] = useState(false);
  const from = shortSource(story.source);
  return (
    <article className="stx">
      {story.image && !gone ? (
        <div className="stx-pic" aria-hidden="true">
          <img src={story.image} alt="" decoding="async" referrerPolicy="no-referrer" onLoad={(e) => e.currentTarget.setAttribute("data-in", "")} onError={() => setGone(true)} />
        </div>
      ) : null}
      <p className="stx-meta">
        <Mark source={story.source} />
        <span>{story.source}</span>
        <time dateTime={story.date}>{longDate(story.date)}</time>
      </p>
      <h3>{story.title}</h3>
      <p className="stx-sum">{story.summary}</p>
      {about.length ? (
        <div className="stx-about">
          <p className="labx-label">This story is about</p>
          <ul>
            {about.map((g) => (
              <li key={g}>
                <button type="button" onClick={() => onGpu(g)}>
                  <b>{gpuLabel(g)}</b>
                  <span className="tnum">
                    <PriceToday gpu={g} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <a className="pill stx-go" data-kind="prime" data-cur="Read" href={story.url} target="_blank" rel="noreferrer">
        Read at {from}
        <Out />
      </a>
      <p className="stx-foot">The line above is ours. The story and its picture are {from}'s.</p>
    </article>
  );
}

export function NewsPage({ gpu, gpus, onGpu, points }: PlaceProps & { points: HistoryPoint[] }) {
  const all = useNews();
  // the page opens on every chip; naming one (in the switch, or on a story) shows that one, here
  const [view, setView] = useState<"all" | GpuId>("all");
  const now = view === "all" ? "" : realGpuOf(view);
  const pick = (v: "all" | GpuId) => {
    setView(v);
    if (v !== "all") onGpu(v);
  };
  // the other chips' months, for "All" (the sentence's own chip is already at hand)
  const h0 = useQuery<IndexHistory>(gpus[0] ? `index:history:${gpus[0]}` : null, () => api.indexHistory(gpus[0]!));
  const h1 = useQuery<IndexHistory>(gpus[1] ? `index:history:${gpus[1]}` : null, () => api.indexHistory(gpus[1]!));
  const h2 = useQuery<IndexHistory>(gpus[2] ? `index:history:${gpus[2]}` : null, () => api.indexHistory(gpus[2]!));
  const lines = gpus.slice(0, 3).map((g, i) => ({ gpu: g, points: (g === gpu ? points : ([h0, h1, h2][i]?.data?.points ?? [])).slice(-31) }));
  const [more, setMore] = useState(false);
  // the rest of the stories open below the fold: bring their first day up into view, gently, once
  const daysRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    daysRef.current?.querySelector(".hm-day")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  }, [more]);
  // a story opened: our one line, its picture, the chips it is about, and the way to the publisher
  const [story, setStory] = useState<NewsItem | null>(null);
  const [storyOpen, setStoryOpen] = useState(false);
  const show = (n: NewsItem) => {
    setStory(n);
    setStoryOpen(true);
  };
  // the day under the pointer, lit on the price line and in the lists at once
  const [hot, setHot] = useState<string | null>(null);
  const updated = useUpdated();
  const sorted = [...all].sort((a, b) => b.date.localeCompare(a.date));
  const listed = (n: NewsItem) => n.gpus.filter((g) => gpus.includes(g));
  // a chip named in the switch narrows the stories too, not only the dots on the price line
  const pool = now ? sorted.filter((n) => n.gpus.includes(now as RealGpuId)) : sorted;
  // what leads: the stories about the chips you can lock here, newest first
  const about = pool.filter((n) => listed(n).length > 0);
  const lead = [...about, ...pool.filter((n) => !about.includes(n))].slice(0, 3);
  const rest = pool.filter((n) => !lead.includes(n));
  // the rest, a day at a time
  const byDay = new Map<string, NewsItem[]>();
  for (const n of rest) byDay.set(n.date, [...(byDay.get(n.date) ?? []), n]);
  const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return (
    <div className="hm-page hm-place hm-newspage">
      <header className="hm-hero hm-hero-split">
        <div>
          <p className="hm-label">{updated ? `Checked ${sinceWord(updated.news)}` : sorted[0] ? `Updated ${shortDate(sorted[0].date)}` : " "}</p>
          <h1>In the news</h1>
        </div>
        {rest.length ? (
          <button type="button" className="hm-src" aria-expanded={more} onClick={() => setMore(!more)} data-cur={more ? undefined : "Open"}>
            {more ? "Show fewer" : `Show all ${pool.length}`}
          </button>
        ) : null}
      </header>
      <NewsLine lines={lines} view={view} onView={pick} stories={sorted} gpus={gpus} hot={hot} onHot={setHot} />
      {now && pool.length === 0 ? <p className="hm-rowlabel">No story here names {gpuLabel(now as RealGpuId)} yet.</p> : null}
      <ul className="hm-stories">
        {lead.map((n) => (
          <li key={n.id} className="hm-tile hm-story" data-hot={n.date === hot || undefined} onMouseEnter={() => setHot(n.date)} onMouseLeave={() => setHot(null)}>
            <p className="hm-story-meta">
              <Mark source={n.source} />
              <span>{n.source}</span>
              <time dateTime={n.date}>{shortDate(n.date)}</time>
            </p>
            <h2>
              <button type="button" className="hm-storyopen" data-cur="Open" aria-haspopup="dialog" onClick={() => show(n)}>
                {n.title}
              </button>
            </h2>
            <p className="hm-story-sum">
              <StoryPic story={n} />
              {n.summary}
            </p>
            <footer>
              <span className="hm-chipgos">
                {listed(n).map((g) => (
                  <ChipGo key={g} gpu={g} onGpu={pick} on={g === now} />
                ))}
              </span>
              <a className="hm-out" data-cur="Read" href={n.url} target="_blank" rel="noreferrer" aria-label={`Read at ${shortSource(n.source)}`} title={`Read at ${shortSource(n.source)}`}>
                <Out />
              </a>
            </footer>
          </li>
        ))}
      </ul>
      {more ? (
        <div className="hm-days" ref={daysRef}>
          {[...byDay].map(([date, items]) => (
            <section key={date} className="hm-day" data-hot={date === hot || undefined} onMouseEnter={() => setHot(date)} onMouseLeave={() => setHot(null)}>
              <p className="hm-day-date">
                <b>{shortDate(date)}</b>
                <span>{weekday(date)}</span>
              </p>
              <ul className="hm-tile hm-daylist">
                {items.map((n) => (
                  <li key={n.id}>
                    <button type="button" data-cur="Open" aria-haspopup="dialog" onClick={() => show(n)}>
                      <Mark source={n.source} />
                      <span className="hm-dl-main">
                        <b>{n.title}</b>
                        <small>{n.summary}</small>
                      </span>
                      <span className="hm-dl-src">
                        {shortSource(n.source)}
                        {listed(n).length ? <em>{listed(n).map((g) => gpuLabel(g)).join(" · ")}</em> : null}
                      </span>
                      <i className="hm-out">
                        <Out />
                      </i>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
      <Picker open={storyOpen} onClose={() => setStoryOpen(false)} mode="sheet" label={story ? story.title : "Story"} width={520}>
        {story ? (
          <StorySheet
            story={story}
            about={listed(story)}
            onGpu={(g) => {
              pick(g);
              setStoryOpen(false);
            }}
          />
        ) : null}
      </Picker>
    </div>
  );
}
