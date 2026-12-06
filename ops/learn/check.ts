// Validate a Learn data folder before it goes live: every file the API serves from
// EMBR_LEARN_DIR must pass the same validators the API runs, plus refresh-only rules.
//   bun ops/learn/check.ts <dir>
// Exit 0 = safe to push. Never pushes anything itself.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { validateLabs, validateNews, validateNewsMeta, validateWhoRunsOnWhat } from "../../packages/learn/src/validate";

// A refresh always ships the news and its checkedAt; the other two are optional.
const REQUIRED = ["news.json", "news-meta.json"];

const dir = process.argv[2];
if (!dir) {
  console.error("usage: bun ops/learn/check.ts <dir>");
  process.exit(2);
}
const problems: string[] = [];
if (!existsSync(dir) || !statSync(dir).isDirectory()) {
  console.error(`learn check FAILED: ${dir} is not a folder`);
  process.exit(1);
}
for (const f of REQUIRED) if (!existsSync(join(dir, f))) problems.push(`${f}: missing (a refresh must ship it)`);
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const files: [string, (x: unknown, f: string) => unknown][] = [
  ["news.json", validateNews],
  ["news-meta.json", validateNewsMeta],
  ["who-runs-on-what.json", validateWhoRunsOnWhat],
  ["labs.json", validateLabs],
];
for (const [f, v] of files) {
  if (!existsSync(join(dir, f))) continue;
  try {
    v(read(f), f);
  } catch (e) {
    problems.push((e as Error).message);
  }
}
if (existsSync(join(dir, "news.json")) && !problems.length) {
  const news = read("news.json") as { title: string; summary: string; url: string }[];
  if (news.length < 12 || news.length > 20) problems.push(`news.json: ${news.length} stories, keep 12 to 20`);
  // the wording guardrail and future dates are enforced inside validateNews (the API runs it too)
}
if (existsSync(join(dir, "labs.json")) && existsSync(join(dir, "who-runs-on-what.json")) && !problems.length) {
  const a = (read("labs.json") as { labs: { lab: string }[] }).labs.map((l) => l.lab).join();
  // compare against the order the API serves who-runs-on-what in (heroOrder)
  const who = (read("who-runs-on-what.json") as { labs: { lab: string; heroOrder: number }[] }).labs;
  const b = [...who].sort((x, y) => x.heroOrder - y.heroOrder).map((l) => l.lab).join();
  if (a !== b) problems.push("labs.json: labs must match who-runs-on-what.json in heroOrder order");
}
if (problems.length) {
  console.error(`learn check FAILED (${dir}):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`learn check ok: ${dir}`);
