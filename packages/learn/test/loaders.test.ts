import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  filterNews,
  LearnDataError,
  loadNews,
  loadWhoRunsOnWhat,
  NEWS_FILE,
  validateNews,
  validateWhoRunsOnWhat,
  WHO_RUNS_FILE,
} from "../src";

const CLIENT = join(import.meta.dir, "../../client/fixtures");
const clientWho = JSON.parse(readFileSync(join(CLIENT, "learn/who-runs-on-what.json"), "utf8"));
const clientNews = JSON.parse(readFileSync(join(CLIENT, "news.json"), "utf8"));
const keys = (o: object) => Object.keys(o).sort();
const clone = <T>(x: T): T => structuredClone(x);

describe("data/learn/who-runs-on-what.json", async () => {
  const who = await loadWhoRunsOnWhat();

  test("loads and validates", () => {
    expect(who.labs.length).toBeGreaterThanOrEqual(5);
  });

  test("same keys as the client fixture at every level", () => {
    expect(keys(who)).toEqual(keys(clientWho));
    for (const lab of who.labs) {
      expect(keys(lab)).toEqual(keys(clientWho.labs[0]));
      for (const c of lab.chips) expect(keys(c)).toEqual(keys(clientWho.labs[0].chips[0]));
    }
  });

  test("the big labs are the heroes, in order", () => {
    const heroes = who.labs.filter((l) => l.hero).map((l) => l.lab);
    expect(heroes).toEqual(["Anthropic", "OpenAI", "xAI", "Google DeepMind"]);
    expect(who.labs.map((l) => l.heroOrder)).toEqual([...who.labs.map((l) => l.heroOrder)].sort((a, b) => a - b));
  });

  test("each listed GPU is linked from at least one lab", () => {
    const linked = new Set(who.labs.flatMap((l) => l.chips.map((c) => c.gpuId)).filter(Boolean));
    expect([...linked].sort()).toEqual(["B200", "H100", "H200"]);
  });

  test("gpuId is set only when the chip text names that GPU (GB200 counts as B200)", () => {
    for (const lab of who.labs)
      for (const c of lab.chips) {
        if (c.gpuId === "H100") expect(c.chip).toContain("H100");
        if (c.gpuId === "H200") expect(c.chip).toContain("H200");
        if (c.gpuId === "B200") expect(c.chip).toMatch(/B200|GB200/);
        if (c.gpuId === null) expect(c.chip).not.toMatch(/\b(H100|H200|B200)\b/);
      }
  });

  test("no placeholder links or fixture sources", () => {
    const text = JSON.stringify(who);
    expect(text).not.toContain("example.com");
    expect(text).not.toContain("Fixture");
  });
});

describe("data/learn/news.json", async () => {
  const news = await loadNews();

  test("loads and validates, 12 to 20 items, Oct to Dec 2026", () => {
    expect(news.length).toBeGreaterThanOrEqual(12);
    expect(news.length).toBeLessThanOrEqual(20);
    for (const n of news) {
      expect(n.date >= "2026-10-01").toBe(true);
      expect(n.date <= "2026-12-31").toBe(true);
    }
  });

  test("same keys as the client fixture", () => {
    for (const n of news) expect(keys(n).filter((k) => k !== "image")).toEqual(keys(clientNews[0]));
  });

  test("guardrail wording: no lab-win-moves-price claims, no firsts", () => {
    const text = news.map((n) => `${n.title} ${n.summary}`).join(" ").toLowerCase();
    for (const bad of ["will push prices", "pushes prices", "sends prices", "drives the price", "first to", "first-ever", "world's first", "first ever"])
      expect(text).not.toContain(bad);
  });
});

describe("filterNews", () => {
  const items = validateNews(clone(clientNews.map((n: { url: string }, i: number) => ({ ...n, url: `https://news.test/${i}` }))));

  test("no gpu returns everything", () => {
    expect(filterNews(items)).toHaveLength(items.length);
    expect(filterNews(items, "")).toHaveLength(items.length);
  });

  test("a gpu keeps its own items plus general ones", () => {
    const h200 = filterNews(items, "H200");
    expect(h200.every((n) => n.gpus.length === 0 || n.gpus.includes("H200"))).toBe(true);
    expect(h200.map((n) => n.id)).toEqual(["n3", "n5", "n6"]);
  });

  test("demo ids map to the real chip; unknown ids return everything", () => {
    expect(filterNews(items, "dB200")).toEqual(filterNews(items, "B200"));
    expect(filterNews(items, "A100")).toHaveLength(items.length);
  });
});

describe("validation rejects bad data", () => {
  const goodWho = JSON.parse(readFileSync(WHO_RUNS_FILE, "utf8"));
  const goodNews = JSON.parse(readFileSync(NEWS_FILE, "utf8"));

  function whoIssues(mutate: (w: typeof goodWho) => void): string[] {
    const w = clone(goodWho);
    mutate(w);
    try {
      validateWhoRunsOnWhat(w);
      return [];
    } catch (e) {
      expect(e).toBeInstanceOf(LearnDataError);
      return (e as LearnDataError).issues;
    }
  }
  function newsIssues(mutate: (n: typeof goodNews) => void): string[] {
    const n = clone(goodNews);
    mutate(n);
    try {
      validateNews(n);
      return [];
    } catch (e) {
      expect(e).toBeInstanceOf(LearnDataError);
      return (e as LearnDataError).issues;
    }
  }

  test("the shipped files pass", () => {
    expect(whoIssues(() => {})).toEqual([]);
    expect(newsIssues(() => {})).toEqual([]);
  });

  test("client fixture placeholders (example.com) are refused", () => {
    expect(() => validateWhoRunsOnWhat(clientWho)).toThrow(/placeholder host/);
    expect(() => validateNews(clientNews)).toThrow(/placeholder host/);
  });

  test("who-runs-on-what field rules", () => {
    expect(whoIssues((w) => (w.labs[0].chips[0].gpuId = "A100")).join()).toContain("gpuId");
    expect(whoIssues((w) => (w.labs[0].chips[0].confidence = "rumour")).join()).toContain("confidence");
    expect(whoIssues((w) => (w.labs[0].chips[0].sourceUrl = "http://anthropic.com")).join()).toContain("https");
    expect(whoIssues((w) => (w.labs[0].chips[0].asOf = "2027-01-01")).join()).toContain("after");
    expect(whoIssues((w) => (w.labs[1].heroOrder = 1)).join()).toContain("duplicate");
    expect(whoIssues((w) => (w.labs[0].chips[0].chip = `TPU ${String.fromCharCode(0x2014)} v7`)).join()).toContain("emdash");
    expect(whoIssues((w) => (w.labs[0].logo = "x.svg")).join()).toContain('unknown field "logo"');
    expect(whoIssues((w) => (w.labs[0].chips = [])).join()).toContain("chips");
  });

  test("news field rules", () => {
    expect(newsIssues((n) => (n[0].summary = "line one\nline two")).join()).toContain("one line");
    expect(newsIssues((n) => (n[0].summary = "x".repeat(201))).join()).toContain("longer than");
    expect(newsIssues((n) => (n[0].gpus = ["A100"])).join()).toContain("unknown GPU");
    expect(newsIssues((n) => (n[1].id = n[0].id)).join()).toContain("duplicate");
    expect(newsIssues((n) => n.reverse()).join()).toContain("newest first");
    expect(newsIssues((n) => (n[0].date = "Dec 3")).join()).toContain("YYYY-MM-DD");
    expect(newsIssues((n) => (n[0].date = "2026-11-31")).join()).toContain("YYYY-MM-DD");
    expect(whoIssues((w) => (w.labs[0].chips[0].asOf = "2026-02-30")).join()).toContain("YYYY-MM-DD");
  });

  test("unreadable and malformed files throw LearnDataError", async () => {
    const dir = mkdtempSync(join(tmpdir(), "embr-learn-"));
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{not json");
    await expect(loadNews(bad)).rejects.toBeInstanceOf(LearnDataError);
    await expect(loadWhoRunsOnWhat(join(dir, "missing.json"))).rejects.toBeInstanceOf(LearnDataError);
  });
});

describe("labs.json and the live override", () => {
  test("labs.json loads, one entry per who-runs-on-what lab, same order", async () => {
    const { loadLabs } = await import("../src");
    const [labs, who] = await Promise.all([loadLabs(), loadWhoRunsOnWhat()]);
    expect(labs.labs.map((l) => l.lab)).toEqual(who.labs.map((l) => l.lab));
  });

  test("EMBR_LEARN_DIR: the newer valid copy wins, a broken live file falls back to the repo", async () => {
    const { loadLearnUpdated } = await import("../src");
    const dir = mkdtempSync(join(tmpdir(), "learn-"));
    const repo = await loadNews();
    const fresh = [{ ...repo[0], id: "n-live-test", url: "https://news.test/live", image: "https://news.test/a.jpg" }, ...repo];
    const now = new Date().toISOString().slice(0, 19) + "Z";
    writeFileSync(join(dir, "news.json"), JSON.stringify(fresh));
    writeFileSync(join(dir, "news-meta.json"), JSON.stringify({ checkedAt: now }));
    process.env.EMBR_LEARN_DIR = dir;
    try {
      expect((await loadNews())[0]!.id).toBe("n-live-test");
      expect((await loadLearnUpdated()).news).toBe(now);
      // an older live copy loses to the repo copy (a deploy shipped newer data)
      writeFileSync(join(dir, "news-meta.json"), JSON.stringify({ checkedAt: "2026-01-01T00:00:00Z" }));
      expect((await loadNews())[0]!.id).toBe(repo[0]!.id);
      // a broken live copy is ignored, and "updated" describes the news actually served
      writeFileSync(join(dir, "news-meta.json"), JSON.stringify({ checkedAt: now }));
      writeFileSync(join(dir, "news.json"), "{ broken");
      expect((await loadNews())[0]!.id).toBe(repo[0]!.id);
      expect((await loadLearnUpdated()).news).not.toBe(now);
    } finally {
      delete process.env.EMBR_LEARN_DIR;
    }
  });

  test("labs follow who-runs-on-what order even when the file does not", async () => {
    const { loadLabs } = await import("../src");
    const dir = mkdtempSync(join(tmpdir(), "learn-"));
    const good = JSON.parse(readFileSync(join(import.meta.dir, "../../../data/learn/labs.json"), "utf8"));
    writeFileSync(join(dir, "labs.json"), JSON.stringify({ ...good, asOf: "2026-12-31", labs: [...good.labs].reverse() }));
    process.env.EMBR_LEARN_DIR = dir;
    try {
      const who = await loadWhoRunsOnWhat();
      expect((await loadLabs()).labs.map((l) => l.lab)).toEqual(who.labs.map((l) => l.lab));
    } finally {
      delete process.env.EMBR_LEARN_DIR;
    }
  });

  test("refresh guards: future dates, future checkedAt, price-claim wording", async () => {
    const { validateNewsMeta } = await import("../src");
    const base = { ...(clientNews[0] as object), url: "https://news.test/1" } as Record<string, unknown>;
    expect(() => validateNews([{ ...base, date: "2099-12-06" }])).toThrow("after");
    expect(() => validateNews([{ ...base, title: "Anthropic launch sends H100 prices higher" }])).toThrow("guardrail");
    expect(() => validateNewsMeta({ checkedAt: "2099-01-01T00:00:00Z" })).toThrow("future");
    expect(() => validateNewsMeta({ checkedAt: "2026-02-30T02:00:00Z" })).toThrow("ISO");
  });

  test("labs and image validation", async () => {
    const { validateLabs } = await import("../src");
    const good = JSON.parse(readFileSync(join(import.meta.dir, "../../../data/learn/labs.json"), "utf8"));
    expect(() => validateLabs(good)).not.toThrow();
    const bad = clone(good);
    bad.labs[0].models[0].out = "2026-11";
    bad.labs[0].sources[0].url = "http://x.test";
    const msg = (() => { try { validateLabs(bad); return ""; } catch (e) { return (e as Error).message; } })();
    expect(msg).toContain("Mon YYYY");
    expect(msg).toContain("https");
    expect(() => validateNews([{ ...(clientNews[0] as object), url: "https://news.test/1", image: "http://insecure.test/x.jpg" }])).toThrow();
  });
});
