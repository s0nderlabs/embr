// Loaders for the curated Learn data in data/learn/ (repo root).
// Both files are hand-verified: every link was opened in a browser before it went in.
// The loaders validate on every read and throw LearnDataError with a list of problems,
// so a bad edit fails loudly at startup instead of reaching the UI.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NewsItem, RealGpuId, WhoRunsOnWhat } from "./types";
import { REAL_GPU_IDS } from "./types";
import { LearnDataError, validateNews, validateWhoRunsOnWhat } from "./validate";

export const DATA_DIR = join(import.meta.dir, "../../../data/learn");
export const WHO_RUNS_FILE = join(DATA_DIR, "who-runs-on-what.json");
export const NEWS_FILE = join(DATA_DIR, "news.json");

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
  const data = validateWhoRunsOnWhat(await readJson(path), path);
  return { ...data, labs: [...data.labs].sort((a, b) => a.heroOrder - b.heroOrder) };
}

/** GET /v1/news. Newest first (the file is kept that way; validation enforces it). */
export async function loadNews(path = NEWS_FILE): Promise<NewsItem[]> {
  return validateNews(await readJson(path), path);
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
