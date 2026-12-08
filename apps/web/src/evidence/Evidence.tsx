/*
  One day's evidence, readable (his ask, Dec 8: the "Evidence" link under a price opened a wall of
  JSON, "could we make this better as well?").

  The file itself is the proof and stays one tap away, untouched. This page only reads it out: the
  day's price, each cloud's number on one line with the middle marked, how many of its hourly
  readings were good, and the two checks anyone can redo: the file's fingerprint and the median.
  Both checks are redone HERE, in the reader's browser, from the bytes just fetched: the page says
  what it computed, never what it was told.

  Every word about the method is the method's own (docs/METHOD.md): FRESH, HELD, OUT, FULL,
  DEGRADED, seeded. It wears the docs' frame (docs.css): same top row, same column, same figure.
*/
import { useEffect, useMemo, useState } from "react";
import { explorerTx, gpuLabel, REAL_GPUS, usd, type ConfigResponse, type GpuId, type IndexHistory } from "@embr/client";
import { TopMark } from "../brand/EmbrLogo";
import { ThemeDisc } from "../chip/ThemeDisc";
import { copyText } from "../lib/copy";
import { API_URL } from "../lib/data";
import { useStage } from "../lib/stage";
import "../home/home.css";
import "../docs/docs.css";
import { FILES } from "./where";
import "./evidence.css";

/** /evidence/2026-12-06/B200: a day and a chip, nothing else is ever fetched */
const PATH = /^\/evidence\/(\d{4}-\d{2}-\d{2})\/([A-Za-z0-9]{2,12})\/?$/;

interface Reading {
  fetched_at: number;
  state: string;
  sha256: string;
  url: string;
  value_u: number | null;
}
interface Cloud {
  cloud: string;
  carry: "FRESH" | "HELD" | "OUT";
  day_value_u: number | null;
  reads_ok: number;
  readings: Reading[];
  url: string;
}
interface EvidenceFile {
  day: string;
  gpu: string;
  clouds: Cloud[];
  values: number[];
  median_u: number | null;
  /** POST, or CARRY on a day with too few clouds read: the day before's price was kept */
  action?: string;
  status: string;
  fresh: number;
  held: number;
  seeded: boolean;
  method_id: string;
  method_hash: string;
  format: string;
}

const CLOUD: Record<string, string> = { verda: "Verda", nebius: "Nebius", lambda: "Lambda", coreweave: "CoreWeave", civo: "Civo", hyperstack: "Hyperstack" };
const cloudName = (id: string) => CLOUD[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
/** the method's three words for a cloud's day, each with what it means */
const CARRY: Record<Cloud["carry"], string> = {
  FRESH: "Read that day",
  HELD: "Held from an earlier day",
  OUT: "Out, not counted",
};
const dayWord = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const hourWord = (ts: number) => `${new Date(ts * 1000).toISOString().slice(11, 16)} UTC`;

/** The method's median, redone: sort, take the middle (or the two middle ones averaged, rounded down), then to the cent, half up. */
function median(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length % 2 ? v[(v.length - 1) / 2]! : Math.floor((v[v.length / 2 - 1]! + v[v.length / 2]!) / 2);
  return Math.floor((mid + 5000) / 10000) * 10000;
}
async function sha256(bytes: ArrayBuffer): Promise<string | null> {
  // (only a page served securely can do this in the browser)
  if (!globalThis.crypto?.subtle) return null;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Load = { state: "loading" } | { state: "missing" } | { state: "ready"; file: EvidenceFile; hash: string | null };
/** the transaction that wrote this day on Solana, and who wrote it, in the engine's own words */
interface Posted {
  href: string;
  by: string;
}

/**
 * Where this day went on chain: its transaction, from the engine's history. Asked for apart from
 * the file, and left out when the engine has no such day (a seeded day was never posted) or does
 * not answer: the page stands on the file alone.
 */
function usePosted(gpu: string | null, day: string | null): Posted | null {
  const [posted, setPosted] = useState<Posted | null>(null);
  useEffect(() => {
    if (!gpu || !day) return;
    let live = true;
    // (the engine counts days from 1970; one day either side, whichever way it reads the ends)
    const id = Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
    void (async () => {
      try {
        const [history, config] = (await Promise.all([
          fetch(`${API_URL}/v1/index/${gpu}/history?from=${id - 1}&to=${id + 1}`).then((r) => r.json()),
          fetch(`${API_URL}/v1/config`).then((r) => r.json()),
        ])) as [IndexHistory, ConfigResponse];
        const point = history.points.find((p) => p.date === day);
        if (!live || !point?.signature || point.seeded) return;
        setPosted({ href: explorerTx(point.signature, config.explorer), by: point.writer === "standby" ? config.cre.standby : config.cre.line });
      } catch {
        /* no engine: no line */
      }
    })();
    return () => {
      live = false;
    };
  }, [gpu, day]);
  return posted;
}

export function Evidence() {
  useStage();
  const m = PATH.exec(location.pathname);
  // (a day that is one: 2026-13-45 has the shape and is no date)
  const day = m?.[1] && !Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`)) ? m[1] : null;
  // (only a chip embr prices: any other word in the address is "no file here", not a crash)
  const gpu = m?.[2] && (REAL_GPUS as readonly string[]).includes(m[2]) ? (m[2] as GpuId) : null;
  const raw = day && gpu ? `${FILES}/${day}/${gpu}.json` : null;
  const [load, setLoad] = useState<Load>(raw ? { state: "loading" } : { state: "missing" });
  const posted = usePosted(gpu, day);

  useEffect(() => {
    if (!raw) return;
    let live = true;
    void (async () => {
      try {
        const res = await fetch(raw);
        if (!res.ok) throw new Error(String(res.status));
        const bytes = await res.arrayBuffer();
        const file = JSON.parse(new TextDecoder().decode(bytes)) as EvidenceFile;
        if (!Array.isArray(file.clouds) || !Array.isArray(file.values)) throw new Error("shape");
        const hash = await sha256(bytes);
        if (live) setLoad({ state: "ready", file, hash });
      } catch {
        if (live) setLoad({ state: "missing" });
      }
    })();
    return () => {
      live = false;
    };
  }, [raw]);

  useEffect(() => {
    document.title = day && gpu ? `${gpuLabel(gpu)} on ${dayWord(day)} · embr evidence` : "embr evidence";
  }, [day, gpu]);

  return (
    <div className="dx ev" data-page="evidence">
      <header className="dx-top">
        <a className="dx-brand" href="/" aria-label="embr, the app">
          <TopMark />
        </a>
        <a className="dx-tag" href="/docs/the-daily-price">
          evidence
        </a>
        <a className="pill dx-open" data-kind="prime" href="/">
          Open embr
        </a>
        <ThemeDisc />
      </header>
      <main className="dx-col">
        {load.state === "ready" && raw && gpu ? (
          <Sheet gpu={gpu} file={load.file} hash={load.hash} raw={raw} posted={posted} />
        ) : load.state === "loading" ? (
          <p className="ev-wait" aria-busy="true">
            Reading the file…
          </p>
        ) : (
          <article className="dx-body">
            <h1 className="dx-title">No evidence file here</h1>
            <p className="dx-lead">There is one file per chip and day, from the first day embr priced. This address has none.</p>
            <p>
              <a href="/docs/the-daily-price">How the daily price is made</a>
            </p>
          </article>
        )}
      </main>
    </div>
  );
}

function Sheet({ gpu, file, hash, raw, posted }: { gpu: GpuId; file: EvidenceFile; hash: string | null; raw: string; posted: Posted | null }) {
  const counted = file.clouds.filter((c) => c.carry !== "OUT" && c.day_value_u !== null).sort((a, b) => a.day_value_u! - b.day_value_u!);
  const out = file.clouds.filter((c) => !counted.includes(c));
  const again = useMemo(() => median(file.values), [file.values]);
  const same = again === file.median_u;
  const [copied, setCopied] = useState(false);
  const label = gpuLabel(gpu);
  // the method: with fewer than 3 clouds read that day, the day is not priced and the day before's price is carried
  const priced = file.median_u !== null && file.action !== "CARRY";
  return (
    <article className="dx-body">
      <h1 className="dx-title">
        {label} on {dayWord(file.day)}
      </h1>
      <p className="dx-lead">
        {priced
          ? `One hour of ${label} was priced at ${usd(String(file.median_u))} that day: the middle of what ${counted.length} clouds posted. Every number behind it is here.`
          : `${label} was not priced from this day's readings: fewer than 3 clouds were read that day, so the previous day's price was carried forward. What was read is here.`}
      </p>

      {priced && file.median_u !== null ? <Dots clouds={counted} mid={file.median_u} /> : null}

      {file.seeded ? (
        <blockquote className="dx-alert" data-kind="note">
          <p className="dx-alert-word">Seeded day</p>
          <p>Recomputed from pages archived at the time, with the same readers and the same method. The real index never posted this day on chain; the fast demo replays days like it.</p>
        </blockquote>
      ) : null}

      <h2 id="clouds">Each cloud that day</h2>
      <p>
        A reader fetched each cloud's public price page once an hour. A cloud with at least 12 good readings gets a day price, the average of them. Status that day:{" "}
        <b>{priced ? file.status : "not priced"}</b> ({file.fresh} read that day{file.held ? `, ${file.held} held` : ""}).
      </p>
      <div className="dx-table">
        <table>
          <thead>
            <tr>
              <th>Cloud</th>
              <th>Day price</th>
              <th>Hourly readings</th>
              <th>Counted</th>
            </tr>
          </thead>
          <tbody>
            {[...counted, ...out].map((c) => (
              <tr key={c.cloud} data-out={c.carry === "OUT" ? "" : undefined} data-mid={c.day_value_u === file.median_u ? "" : undefined}>
                <td>
                  {/* (the address comes from the file: only a plain web address is ever made a link) */}
                  <a href={/^https:\/\//.test(c.url) ? c.url : undefined} target="_blank" rel="noreferrer">
                    {cloudName(c.cloud)}
                  </a>
                  {/* a phone has no room for the last column: its words stand under the name there */}
                  <small className="ev-carry">{CARRY[c.carry] ?? c.carry}</small>
                </td>
                <td className="tnum">{c.day_value_u !== null ? <b>{usd(String(c.day_value_u))}</b> : "none"}</td>
                <td>
                  <span className="ev-ticks" role="img" aria-label={`${c.reads_ok} of ${c.readings.length} hourly readings were good`}>
                    {c.readings.map((r, n) => (
                      <i key={n} data-ok={r.state === "OK" ? "" : undefined} title={`${hourWord(r.fetched_at)}: ${r.state === "OK" && r.value_u !== null ? usd(String(r.value_u)) : "no price read"}`} />
                    ))}
                  </span>
                  <small className="tnum">
                    {c.reads_ok} of {c.readings.length}
                  </small>
                </td>
                <td>{CARRY[c.carry] ?? c.carry}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 id="check">Check it yourself</h2>
      <p>Two checks, both redone in your browser just now from the file's own bytes.</p>
      <ol className="ev-checks">
        <li>
          <b>The middle.</b>{" "}
          {counted.length === 0 || again === null ? (
            "No cloud had a price to count that day."
          ) : (
            <>
              The counted prices in order: {counted.map((c) => usd(String(c.day_value_u))).join(", ")}.{" "}
              {counted.length % 2 ? "The middle one" : "The middle two, averaged and rounded to the cent,"} {counted.length % 2 ? "is" : "give"}{" "}
              <b className="tnum">{usd(String(again))}</b>.{" "}
              {priced ? (
                <span className="ev-verdict" data-ok={same ? "" : undefined}>
                  {same ? "Matches the file." : `The file says ${file.median_u !== null ? usd(String(file.median_u)) : "nothing"}.`}
                </span>
              ) : (
                "It was not used: the day was not priced."
              )}
            </>
          )}
        </li>
        <li>
          <b>The fingerprint.</b>{" "}
          {priced && !file.seeded ? "The file's sha256 is stored on chain with that day's price, so a changed file would show." : "The file's sha256 names these exact bytes, so a changed file would show."}{" "}
          {hash ? (
            <>
              Computed here:
              <span className="ev-hash">
                <code>{hash}</code>
                <button
                  type="button"
                  className="hm-src"
                  onClick={() =>
                    void copyText(hash).then((ok) => {
                      setCopied(ok);
                      window.setTimeout(() => setCopied(false), 1400);
                    })
                  }
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </span>
            </>
          ) : (
            "Run sha256 on the downloaded file to get it."
          )}
        </li>
      </ol>

      <nav className="dx-steps ev-links" aria-label="Go further">
        <a className="hm-tile dx-step" href={raw} target="_blank" rel="noreferrer">
          <small>The proof itself</small>
          <b>Open the raw file</b>
        </a>
        {posted && priced ? (
          <a className="hm-tile dx-step" href={posted.href} target="_blank" rel="noreferrer">
            <small>{posted.by}</small>
            <b>See it on Solana</b>
          </a>
        ) : (
          <a className="hm-tile dx-step" href="/docs/the-daily-price">
            <small>The rules</small>
            <b>How the daily price is made</b>
          </a>
        )}
      </nav>
      <p className="dx-meta">
        {file.format} · {file.method_id} · method hash <code>{file.method_hash.slice(0, 16)}…</code>
      </p>
    </article>
  );
}

/** true on a phone-width window, and kept true to it */
function useNarrow(): boolean {
  const q = "(max-width: 640px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

/**
 * Every counted cloud as a dot on one line, cheapest at the left, with the day's price marked: the
 * docs' own figure, from this day's numbers. Drawn at the size it is shown (a phone gets a narrow
 * drawing of its own, not the wide one shrunk until its words cannot be read).
 */
function Dots({ clouds, mid }: { clouds: Cloud[]; mid: number }) {
  const narrow = useNarrow();
  if (!clouds.length) return null;
  const W = narrow ? 350 : 760;
  const pad = narrow ? 34 : 70;
  const vals = clouds.map((c) => c.day_value_u!);
  const lo = Math.min(...vals, mid);
  const hi = Math.max(...vals, mid);
  const span = hi - lo || 1;
  const x = (v: number) => pad + ((v - lo) / span) * (W - pad * 2);
  // names sit under their dots; ones that would touch step down a row, and come back up when there is room
  const need = narrow ? 70 : 92;
  const rows = narrow ? 3 : 2;
  const lastAt: number[] = Array.from({ length: rows }, () => -999);
  const marks = clouds.map((c) => {
    const at = x(c.day_value_u!);
    let row = lastAt.findIndex((l) => at - l >= need);
    if (row < 0) row = lastAt.indexOf(Math.min(...lastAt));
    lastAt[row] = at;
    return { c, at, row };
  });
  const depth = Math.max(...marks.map((m) => m.row));
  const H = 162 + depth * 38;
  const midX = x(mid);
  // the price's label stays inside the card however far to a side the middle falls
  const anchor = midX < W * 0.25 ? "start" : midX > W * 0.75 ? "end" : "middle";
  return (
    <figure className="dx-fig" data-art="">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${clouds.length} clouds' posted prices from ${usd(String(lo))} to ${usd(String(hi))}, with the day's price at ${usd(String(mid))}`}>
        <path className="f-none s-hair" d={`M${pad - 10} 96H${W - pad + 10}`} strokeWidth="1.4" strokeLinecap="round" />
        <path className="f-none s-blue" d={`M${midX.toFixed(1)} 46V88`} strokeWidth="2" strokeLinecap="round" />
        <text className="f-blue" x={midX.toFixed(1)} y="32" fontSize="15" fontWeight="650" textAnchor={anchor}>
          The day's price: {usd(String(mid))}
        </text>
        {marks.map(({ c, at, row }) => (
          <g key={c.cloud}>
            {row ? <path className="f-none s-hair" d={`M${at.toFixed(1)} 106V${112 + row * 38}`} strokeWidth="1.2" strokeLinecap="round" /> : null}
            <circle className={c.day_value_u === mid ? "f-ink" : "f-ink3"} cx={at.toFixed(1)} cy="96" r="5.5" />
            <text className="f-ink" x={at.toFixed(1)} y={128 + row * 38} fontSize="13" fontWeight="620" textAnchor="middle">
              {usd(String(c.day_value_u))}
            </text>
            <text className="f-ink3" x={at.toFixed(1)} y={144 + row * 38} fontSize="12" fontWeight="500" textAnchor="middle">
              {cloudName(c.cloud)}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
