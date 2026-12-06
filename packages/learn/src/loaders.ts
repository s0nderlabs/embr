// Loaders for the curated Learn data in data/learn/ (repo root).
// Both files are hand-verified: every link was opened in a browser before it went in.
// The loaders validate on every read and throw LearnDataError with a list of problems,
// so a bad edit fails loudly at startup instead of reaching the UI.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { LabsAbout, LearnUpdated, NewsItem, RealGpuId, WhoRunsOnWhat } from "./types";
import { REAL_GPU_IDS } from "./types";
import { LearnDataError, validateLabs, validateNews, validateNewsMeta, validateWhoRunsOnWhat } from "./validate";

export const DATA_DIR = join(import.meta.dir, "../../../data/learn");
export const WHO_RUNS_FILE = join(DATA_DIR, "who-runs-on-what.json");
export const NEWS_FILE = join(DATA_DIR, "news.json");
export const LABS_FILE = join(DATA_DIR, "labs.json");
export const NEWS_META_FILE = join(DATA_DIR, "news-meta.json");

/**
 * Live override: EMBR_LEARN_DIR (on the box /var/lib/embr/learn) holds refreshed copies written
 * by ops/learn/push.sh, so News can be updated without a commit. For each file the live copy and
 * the repo copy are both read; invalid copies are dropped (a bad push can never blank a page), and
 * of the valid ones the newer wins (news by its news-meta.json checkedAt, the others by asOf), so a
 * stale live file can never hide newer data shipped in a deploy. Ties go to the live copy.
 */
type Source = "live" | "repo";
interface Loaded<T> {
  data: T;
  from: Source;
  dir: string;
}

function liveDir(): string | null {
  return process.env.EMBR_LEARN_DIR || null;
}

async function tryLoad<T>(dir: string, name: string, validate: (x: unknown, file: string) => T): Promise<T | null> {
  const p = join(dir, name);
  if (!existsSync(p)) return null;
  try {
    return validate(await readJson(p), p);
  } catch (e) {
    console.error(`[learn] ${p} rejected: ${(e as Error).message.split("\n")[0]}`);
    return null;
  }
}

async function loadNewer<T>(name: string, validate: (x: unknown, file: string) => T, stamp: (d: T, dir: string) => Promise<string>): Promise<Loaded<T>> {
  const live = liveDir();
  const liveData = live ? await tryLoad(live, name, validate) : null;
  const repoData = await tryLoad(DATA_DIR, name, validate);
  if (liveData && repoData) {
    const [ls, rs] = await Promise.all([stamp(liveData, live!), stamp(repoData, DATA_DIR)]);
    return rs > ls ? { data: repoData, from: "repo", dir: DATA_DIR } : { data: liveData, from: "live", dir: live! };
  }
  if (liveData) return { data: liveData, from: "live", dir: live! };
  if (repoData) return { data: repoData, from: "repo", dir: DATA_DIR };
  // neither copy is usable: surface the repo file's real error
  return { data: validate(await readJson(join(DATA_DIR, name)), join(DATA_DIR, name)), from: "repo", dir: DATA_DIR };
}

const byAsOf = async (d: { asOf: string }) => d.asOf;
async function newsStamp(_d: unknown, dir: string): Promise<string> {
  return (await tryLoad(dir, "news-meta.json", validateNewsMeta))?.checkedAt ?? "";
}

async function readJson(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    throw new LearnDataError(path, [`cannot read file: ${(e as Error).message}`]);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new LearnDataError(path, [`invalid JSON: ${(e as Error).message}`]);
  }
}

/** GET /v1/learn/who-runs-on-what. Labs come back sorted by heroOrder. */
export async function loadWhoRunsOnWhat(path = WHO_RUNS_FILE): Promise<WhoRunsOnWhat> {
  const data = path === WHO_RUNS_FILE ? (await loadNewer("who-runs-on-what.json", validateWhoRunsOnWhat, byAsOf)).data : validateWhoRunsOnWhat(await readJson(path), path);
  return { ...data, labs: [...data.labs].sort((a, b) => a.heroOrder - b.heroOrder) };
}

async function loadNewsFrom(): Promise<Loaded<NewsItem[]>> {
  return loadNewer("news.json", validateNews, newsStamp);
}

/** GET /v1/news. Newest first (the file is kept that way; validation enforces it). */
export async function loadNews(path = NEWS_FILE): Promise<NewsItem[]> {
  return path === NEWS_FILE ? (await loadNewsFrom()).data : validateNews(await readJson(path), path);
}

/** GET /v1/learn/labs. Served in the same order as who-runs-on-what (labs it does not list go last). */
export async function loadLabs(path = LABS_FILE): Promise<LabsAbout> {
  const data = path === LABS_FILE ? (await loadNewer("labs.json", validateLabs, byAsOf)).data : validateLabs(await readJson(path), path);
  const order = (await loadWhoRunsOnWhat()).labs.map((l) => l.lab);
  const rank = (lab: string) => (order.includes(lab) ? order.indexOf(lab) : order.length);
  return { ...data, labs: [...data.labs].sort((a, b) => rank(a.lab) - rank(b.lab)) };
}

/** GET /v1/learn/updated. `news` is the checkedAt stored beside the news actually served. */
export async function loadLearnUpdated(): Promise<LearnUpdated> {
  const [news, who, labs] = await Promise.all([loadNewsFrom(), loadWhoRunsOnWhat(), loadLabs()]);
  const checked = await newsStamp(null, news.dir);
  return { news: checked || `${news.data[0]?.date ?? who.asOf}T00:00:00Z`, whoRunsOnWhat: who.asOf, labs: labs.asOf };
}

/**
 * The `?gpu=` filter. Accepts a real id ("H100") or a demo-clock id ("dH100", same chip).
 * An item with no gpus is general market news and is kept for every GPU.
 * Unknown or empty `gpu` returns everything.
 */
export function filterNews(items: NewsItem[], gpu?: string | null): NewsItem[] {
  if (!gpu) return items;
  const real = (gpu.startsWith("d") ? gpu.slice(1) : gpu) as RealGpuId;
  if (!REAL_GPU_IDS.includes(real)) return items;
  return items.filter((n) => n.gpus.length === 0 || n.gpus.includes(real));
}
