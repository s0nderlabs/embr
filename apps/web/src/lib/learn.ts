/*
  Who runs on what, and the news. Read from the API like everything else.
  The mock server answers with placeholder entries (source "Fixture"), which tell you nothing
  about a design, so in the lab those are swapped for the repo's researched files.
*/
import { type GpuId, type LearnLab, type NewsItem, REAL_GPUS, type RealGpuId, realGpuOf, type WhoRunsOnWhat } from "@embr/client";
import realLabs from "../../../../data/learn/who-runs-on-what.json";
import realNews from "../../../../data/learn/news.json";
import { api, useQuery } from "./data";

const isFixture = (source: string | undefined) => !source || /fixture/i.test(source);

export function useLabs(): LearnLab[] {
  const q = useQuery<WhoRunsOnWhat>("learn:labs", () => api.whoRunsOnWhat());
  const labs = q.data?.labs;
  if (!labs) return [];
  const placeholder = isFixture(labs[0]?.chips[0]?.source);
  const list = placeholder ? (realLabs as unknown as WhoRunsOnWhat).labs : labs;
  return [...list].sort((a, b) => a.heroOrder - b.heroOrder);
}

export function useNews(gpu?: GpuId): NewsItem[] {
  const q = useQuery<NewsItem[]>(`learn:news:${gpu ?? "all"}`, () => api.news(gpu ? { gpu } : {}));
  if (!q.data) return [];
  const list = isFixture(q.data[0]?.source) ? (realNews as unknown as NewsItem[]) : q.data;
  return gpu ? list.filter((n) => n.gpus.length === 0 || n.gpus.includes(realGpuOf(gpu))) : list;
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
