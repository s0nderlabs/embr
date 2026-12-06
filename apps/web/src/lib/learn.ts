/*
  Who runs on what, who each lab is, and the news. Read from the API like everything else.
  The mock server answers with placeholder entries (source "Fixture"), which tell you nothing
  about a design, so in the lab those are swapped for the repo's researched files.
*/
import { type GpuId, type LabAbout, type LabsAbout, type LearnLab, type LearnUpdated, type NewsItem, REAL_GPUS, type RealGpuId, realGpuOf, type WhoRunsOnWhat } from "@embr/client";
import realAbout from "../../../../data/learn/labs.json";
import realLabs from "../../../../data/learn/who-runs-on-what.json";
import realNews from "../../../../data/learn/news.json";
import { useEffect } from "react";
import { api, invalidate, useQuery } from "./data";

const isFixture = (source: string | undefined) => !source || /fixture/i.test(source);

/** Whether the API is answering with placeholders (the mock), so the researched files stand in. Null while loading. */
function usePlaceholder(): boolean | null {
  const q = useQuery<WhoRunsOnWhat>("learn:labs", () => api.whoRunsOnWhat());
  return q.data ? isFixture(q.data.labs[0]?.chips[0]?.source) : null;
}

export function useLabs(): LearnLab[] {
  const q = useQuery<WhoRunsOnWhat>("learn:labs", () => api.whoRunsOnWhat());
  const placeholder = usePlaceholder();
  const labs = q.data?.labs;
  if (!labs) return [];
  const list = placeholder ? (realLabs as unknown as WhoRunsOnWhat).labs : labs;
  return [...list].sort((a, b) => a.heroOrder - b.heroOrder);
}

/**
 * Who each lab is and what it makes, by the lab's key, and the day those facts were last read.
 * Asked for at the same time as the labs themselves. If the API cannot answer (or answers as the
 * mock), the researched file bundled with the app stands in, so the sheet is never left bare.
 */
export function useLabFacts(): { asOf: string; of: (lab: string) => LabAbout | undefined } | null {
  const placeholder = usePlaceholder();
  const q = useQuery<LabsAbout>("learn:about", () => api.labs());
  if (placeholder === null) return null;
  const data = placeholder || q.error ? (realAbout as LabsAbout) : q.data;
  if (!data) return null;
  return { asOf: data.asOf, of: (lab) => data.labs.find((l) => l.lab === lab) };
}

export function useNews(gpu?: GpuId): NewsItem[] {
  const q = useQuery<NewsItem[]>(`learn:news:${gpu ?? "all"}`, () => api.news(gpu ? { gpu } : {}));
  if (!q.data) return [];
  const list = isFixture(q.data[0]?.source) ? (realNews as unknown as NewsItem[]) : q.data;
  return gpu ? list.filter((n) => n.gpus.length === 0 || n.gpus.includes(realGpuOf(gpu))) : list;
}

/** How often an open tab asks again whether the news or the labs data were refreshed. */
const RECHECK_MS = 10 * 60_000;

/**
 * When the news and the labs data were last checked, as the API tells it. Null while loading, on
 * an error, and in the lab (the mock's times describe its placeholders): the pages then date
 * themselves from the newest thing they show. A tab left open asks again every ten minutes, so a
 * refresh on the server shows up without a reload and "today" does not outlive the day.
 */
export function useUpdated(): LearnUpdated | null {
  const placeholder = usePlaceholder();
  const q = useQuery<LearnUpdated>("learn:updated", () => api.learnUpdated());
  useEffect(() => {
    const id = window.setInterval(() => invalidate("learn:"), RECHECK_MS);
    return () => window.clearInterval(id);
  }, []);
  return placeholder === false ? (q.data ?? null) : null;
}

/** The chips of a lab that embr lists, once each, in the order embr lists them. */
export function tradable(lab: LearnLab): RealGpuId[] {
  const have = new Set(lab.chips.map((c) => c.gpuId).filter((g): g is RealGpuId => g !== null));
  return REAL_GPUS.filter((g) => have.has(g));
}

/** The chips of a lab that embr does not list, by name, once each. */
export function elsewhere(lab: LearnLab): string[] {
  const seen = new Set<string>();
  for (const c of lab.chips) if (c.gpuId === null) seen.add(c.chip.replace(/\s*\(.*\)$/, ""));
  return [...seen];
}

/** Labs that run on a chip embr lists. */
export function labsOn(labs: LearnLab[], gpu: GpuId): LearnLab[] {
  const real = realGpuOf(gpu);
  return labs.filter((l) => l.chips.some((c) => c.gpuId === real));
}
