// Hand-written schema checks for data/learn/*.json (no runtime dependency).
// They enforce the CONTRACT shapes plus the product guardrails we can check mechanically:
// real https links (no example.com placeholders), one-line summaries, no emdash, gpuId only
// for the listed GPUs, unique ids and hero orders.

import { REAL_GPU_IDS, type LabsAbout, type NewsItem, type WhoRunsOnWhat } from "./types";

export class LearnDataError extends Error {
  constructor(
    public readonly file: string,
    public readonly issues: string[],
  ) {
    super(`${file}: ${issues.length} problem(s)\n- ${issues.join("\n- ")}`);
    this.name = "LearnDataError";
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMDASH = String.fromCharCode(0x2014);
const PLACEHOLDER_HOSTS = ["example.com", "example.org", "localhost"];
export const MAX_SUMMARY = 200;
export const MAX_TITLE = 120;

type Issues = string[];

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function str(issues: Issues, where: string, v: unknown, max = 500): v is string {
  if (typeof v !== "string" || v.trim() === "") {
    issues.push(`${where}: expected a non-empty string`);
    return false;
  }
  if (v.length > max) issues.push(`${where}: longer than ${max} characters`);
  if (v.includes(EMDASH)) issues.push(`${where}: contains an emdash`);
  if (/[\r\n]/.test(v)) issues.push(`${where}: must be one line`);
  return true;
}

function date(issues: Issues, where: string, v: unknown, notAfter?: string): void {
  // Round-trip through Date: Bun's parser rolls "2026-02-30" over to March 2 instead of failing.
  const t = typeof v === "string" && DATE_RE.test(v) ? Date.parse(`${v}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) {
    issues.push(`${where}: expected YYYY-MM-DD`);
    return;
  }
  if (notAfter && v > notAfter) issues.push(`${where}: ${v} is after ${notAfter}`);
}

function url(issues: Issues, where: string, v: unknown): void {
  if (!str(issues, where, v, 2000)) return;
  let u: URL;
  try {
    u = new URL(v as string);
  } catch {
    issues.push(`${where}: not a URL`);
    return;
  }
  if (u.protocol !== "https:") issues.push(`${where}: must be https`);
  if (PLACEHOLDER_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)))
    issues.push(`${where}: placeholder host ${u.hostname}`);
}

function strArray(issues: Issues, where: string, v: unknown, allowEmpty: boolean): void {
  if (!Array.isArray(v)) {
    issues.push(`${where}: expected an array`);
    return;
  }
  if (!allowEmpty && v.length === 0) issues.push(`${where}: must not be empty`);
  v.forEach((x, i) => str(issues, `${where}[${i}]`, x, 120));
}

function noExtraKeys(issues: Issues, where: string, o: Record<string, unknown>, keys: string[]): void {
  for (const k of Object.keys(o)) if (!keys.includes(k)) issues.push(`${where}: unknown field "${k}"`);
}

export function validateWhoRunsOnWhat(x: unknown, file = "who-runs-on-what.json"): WhoRunsOnWhat {
  const issues: Issues = [];
  if (!isObj(x)) throw new LearnDataError(file, ["top level must be an object"]);
  noExtraKeys(issues, "root", x, ["asOf", "labs"]);
  date(issues, "asOf", x.asOf);
  const top = typeof x.asOf === "string" ? x.asOf : undefined;
  if (!Array.isArray(x.labs) || x.labs.length === 0) issues.push("labs: expected a non-empty array");
  const labs = Array.isArray(x.labs) ? x.labs : [];
  const names = new Set<string>();
  const orders = new Set<number>();
  labs.forEach((lab, i) => {
    const w = `labs[${i}]`;
    if (!isObj(lab)) return issues.push(`${w}: expected an object`);
    noExtraKeys(issues, w, lab, ["lab", "displayName", "hero", "heroOrder", "models", "chips"]);
    if (str(issues, `${w}.lab`, lab.lab, 80)) {
      if (names.has(lab.lab as string)) issues.push(`${w}.lab: duplicate "${lab.lab}"`);
      names.add(lab.lab as string);
    }
    str(issues, `${w}.displayName`, lab.displayName, 80);
    if (typeof lab.hero !== "boolean") issues.push(`${w}.hero: expected boolean`);
    if (!Number.isInteger(lab.heroOrder) || (lab.heroOrder as number) < 1) {
      issues.push(`${w}.heroOrder: expected a positive integer`);
    } else {
      if (orders.has(lab.heroOrder as number)) issues.push(`${w}.heroOrder: duplicate ${lab.heroOrder}`);
      orders.add(lab.heroOrder as number);
    }
    strArray(issues, `${w}.models`, lab.models, false);
    if (!Array.isArray(lab.chips) || lab.chips.length === 0) {
      issues.push(`${w}.chips: expected a non-empty array`);
      return;
    }
    lab.chips.forEach((c, j) => {
      const wc = `${w}.chips[${j}]`;
      if (!isObj(c)) return issues.push(`${wc}: expected an object`);
      noExtraKeys(issues, wc, c, ["chip", "gpuId", "clouds", "source", "sourceUrl", "asOf", "confidence"]);
      str(issues, `${wc}.chip`, c.chip, 80);
      if (c.gpuId !== null && !REAL_GPU_IDS.includes(c.gpuId as never))
        issues.push(`${wc}.gpuId: must be null or one of ${REAL_GPU_IDS.join(", ")}`);
      strArray(issues, `${wc}.clouds`, c.clouds, false);
      str(issues, `${wc}.source`, c.source, 120);
      url(issues, `${wc}.sourceUrl`, c.sourceUrl);
      date(issues, `${wc}.asOf`, c.asOf, top);
      if (c.confidence !== "confirmed" && c.confidence !== "reported")
        issues.push(`${wc}.confidence: must be "confirmed" or "reported"`);
    });
  });
  if (issues.length) throw new LearnDataError(file, issues);
  return x as unknown as WhoRunsOnWhat;
}

/** Product guardrail: never word a story as a lab win (or launch) moving a chip's price. */
export const PRICE_CLAIM_RE = /\b(win|wins|winning|launch|launches|release|releases)\b.{0,60}\b(moves?|lifts?|sends?|drives?|pushes?|boosts?)\b.{0,40}\b(price|prices)\b/i;
const BANNED_PHRASES = ["will push prices", "pushes prices", "sends prices", "drives the price", "first to", "first-ever", "world's first", "first ever"];

/** Latest date a story may carry: tomorrow in UTC (publishers in later time zones). */
function tomorrowUtc(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}

export function validateNews(x: unknown, file = "news.json"): NewsItem[] {
  const issues: Issues = [];
  if (!Array.isArray(x)) throw new LearnDataError(file, ["top level must be an array"]);
  const ids = new Set<string>();
  const urls = new Set<string>();
  let prev: string | null = null;
  x.forEach((n, i) => {
    const w = `[${i}]`;
    if (!isObj(n)) return issues.push(`${w}: expected an object`);
    noExtraKeys(issues, w, n, ["id", "date", "title", "summary", "url", "source", "gpus", "image"]);
    if (n.image !== undefined) url(issues, `${w}.image`, n.image);
    if (str(issues, `${w}.id`, n.id, 120)) {
      if (ids.has(n.id as string)) issues.push(`${w}.id: duplicate "${n.id}"`);
      ids.add(n.id as string);
    }
    date(issues, `${w}.date`, n.date, tomorrowUtc());
    const text = `${n.title ?? ""} ${n.summary ?? ""}`;
    if (PRICE_CLAIM_RE.test(text) || BANNED_PHRASES.some((b) => text.toLowerCase().includes(b)))
      issues.push(`${w}: wording breaks the guardrail (lab news moving a chip price, or a "first" claim)`);
    if (typeof n.date === "string") {
      if (prev !== null && n.date > prev) issues.push(`${w}.date: list must be newest first`);
      prev = n.date;
    }
    str(issues, `${w}.title`, n.title, MAX_TITLE);
    str(issues, `${w}.summary`, n.summary, MAX_SUMMARY);
    url(issues, `${w}.url`, n.url);
    if (typeof n.url === "string") {
      if (urls.has(n.url)) issues.push(`${w}.url: duplicate link`);
      urls.add(n.url);
    }
    str(issues, `${w}.source`, n.source, 120);
    if (!Array.isArray(n.gpus)) issues.push(`${w}.gpus: expected an array`);
    else {
      n.gpus.forEach((g, k) => {
        if (!REAL_GPU_IDS.includes(g as never)) issues.push(`${w}.gpus[${k}]: unknown GPU "${g}"`);
      });
      if (new Set(n.gpus).size !== n.gpus.length) issues.push(`${w}.gpus: duplicates`);
    }
  });
  if (issues.length) throw new LearnDataError(file, issues);
  return x as NewsItem[];
}

const MONTH_RE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/;

export function validateLabs(x: unknown, file = "labs.json"): LabsAbout {
  const issues: Issues = [];
  if (!isObj(x)) throw new LearnDataError(file, ["top level must be an object"]);
  noExtraKeys(issues, "root", x, ["asOf", "labs"]);
  date(issues, "asOf", x.asOf);
  if (!Array.isArray(x.labs) || x.labs.length === 0) issues.push("labs: expected a non-empty array");
  const names = new Set<string>();
  (Array.isArray(x.labs) ? x.labs : []).forEach((lab, i) => {
    const w = `labs[${i}]`;
    if (!isObj(lab)) return issues.push(`${w}: expected an object`);
    noExtraKeys(issues, w, lab, ["lab", "about", "founded", "based", "ledBy", "people", "site", "models", "sources"]);
    if (str(issues, `${w}.lab`, lab.lab, 80)) {
      if (names.has(lab.lab as string)) issues.push(`${w}.lab: duplicate "${lab.lab}"`);
      names.add(lab.lab as string);
    }
    str(issues, `${w}.about`, lab.about, 400);
    for (const k of ["founded", "based", "ledBy", "people", "site"]) str(issues, `${w}.${k}`, lab[k], 80);
    if (!Array.isArray(lab.models) || lab.models.length === 0) issues.push(`${w}.models: expected a non-empty array`);
    (Array.isArray(lab.models) ? lab.models : []).forEach((m, j) => {
      const wm = `${w}.models[${j}]`;
      if (!isObj(m)) return issues.push(`${wm}: expected an object`);
      noExtraKeys(issues, wm, m, ["name", "out"]);
      str(issues, `${wm}.name`, m.name, 80);
      // "" = the release month is not published (two Mistral models on Dec 7)
      if (typeof m.out !== "string" || (m.out !== "" && !MONTH_RE.test(m.out))) issues.push(`${wm}.out: expected "Mon YYYY" or ""`);
    });
    if (!Array.isArray(lab.sources) || lab.sources.length === 0) issues.push(`${w}.sources: expected a non-empty array`);
    (Array.isArray(lab.sources) ? lab.sources : []).forEach((s, j) => {
      const ws = `${w}.sources[${j}]`;
      if (!isObj(s)) return issues.push(`${ws}: expected an object`);
      noExtraKeys(issues, ws, s, ["name", "url"]);
      str(issues, `${ws}.name`, s.name, 80);
      url(issues, `${ws}.url`, s.url);
    });
  });
  if (issues.length) throw new LearnDataError(file, issues);
  return x as unknown as LabsAbout;
}

/** news-meta.json: {checkedAt} written by the refresh job (ISO UTC, e.g. 2026-12-07T02:00:00Z). */
export function validateNewsMeta(x: unknown, file = "news-meta.json"): { checkedAt: string } {
  const issues: Issues = [];
  if (!isObj(x)) throw new LearnDataError(file, ["top level must be an object"]);
  noExtraKeys(issues, "root", x, ["checkedAt"]);
  const v = typeof x.checkedAt === "string" ? x.checkedAt : "";
  const t = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/.test(v) ? Date.parse(v) : Number.NaN;
  // round-trip like date(): Bun rolls 2026-02-30 over to March 2 instead of failing
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 16) !== v.slice(0, 16))
    issues.push("checkedAt: expected an ISO UTC time like 2026-12-07T02:00:00Z");
  else if (t > Date.now() + 3_600_000) issues.push("checkedAt: in the future");
  if (issues.length) throw new LearnDataError(file, issues);
  return x as { checkedAt: string };
}
