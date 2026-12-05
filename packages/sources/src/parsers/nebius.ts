// Nebius: the markdown version of the Compute pricing docs page.
// URL: https://docs.nebius.com/compute/resources/pricing.md
//
// Each GPU platform is a "#### NVIDIA(R) <GPU> NVLink[, platform id]" section holding one USD table
// and one ILS table. Three layouts are known (seen in the Sep 30 to Dec 5 2026 archive), all read:
//   - Sep 30 to Oct 20: "<Tab title="USD"> ... </Tab>" blocks;
//   - Oct 21 to Oct 30: a bold "**USD**" line followed by a plain markdown table;
//   - since Oct 31: blockquote tabs, "> [tab] USD" followed by "> | ... |" table lines.
// A USD table can hold dated sub-tables ("Item - from October 8, 2026", "Item - from October 1
// until October 8, 2026", "Item - before October 1, 2026"). The block in force at the fetch time is
// used; a price shown "from date X" counts from 00:00 UTC of X.
// Rows starting with "Preemptible" are spot prices and are skipped. Prices are already per GPU-hour
// ("Per: 1 GPU hour"). When a GPU has more than one platform section (B200 has two), all must agree.

import { agree, all, fail, priceReading } from "../parse";
import { GPUS, type CloudParser, type GpuId, type GpuReading, type ParseContext, type ParseResult } from "../types";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function dateU(monthDay: string, year: string): number | null {
  const m = /^([A-Za-z]+)\s+(\d{1,2})$/.exec(monthDay.trim());
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]!.toLowerCase());
  if (mi < 0) return null;
  return Date.UTC(Number(year), mi, Number(m[2])) / 1000;
}

interface Block {
  from: number; // unix seconds, -Infinity if open
  until: number; // unix seconds, +Infinity if open
  rows: string[][];
}

/** parse the qualifier after "Item" in a header cell; null if unknown wording */
function rangeOf(qual: string): { from: number; until: number } | null {
  const q = qual.replace(/^[^A-Za-z]*/, "").trim(); // drop the dash and spaces
  if (q === "") return { from: -Infinity, until: Infinity };
  let m = /^from\s+([A-Za-z]+\s+\d{1,2})(?:,\s*(\d{4}))?\s+until\s+([A-Za-z]+\s+\d{1,2}),\s*(\d{4})$/i.exec(q);
  if (m) {
    const from = dateU(m[1]!, m[2] ?? m[4]!);
    const until = dateU(m[3]!, m[4]!);
    return from === null || until === null ? null : { from, until };
  }
  m = /^from\s+([A-Za-z]+\s+\d{1,2}),\s*(\d{4})$/i.exec(q);
  if (m) {
    const from = dateU(m[1]!, m[2]!);
    return from === null ? null : { from, until: Infinity };
  }
  m = /^before\s+([A-Za-z]+\s+\d{1,2}),\s*(\d{4})$/i.exec(q);
  if (m) {
    const until = dateU(m[1]!, m[2]!);
    return until === null ? null : { from: -Infinity, until };
  }
  return null;
}

function cells(line: string): string[] {
  const t = line.trim();
  return t.slice(1, t.endsWith("|") ? -1 : undefined).split("|").map((c) => c.trim());
}

/** split a USD table into dated blocks; null if a header is not understood */
function blocksOf(tableLines: string[]): Block[] | null {
  const blocks: Block[] = [];
  let cur: Block | null = null;
  for (const raw of tableLines) {
    if (!raw.trim().startsWith("|")) continue;
    const c = cells(raw);
    if (c.every((x) => /^:?-+:?$/.test(x))) continue; // separator row
    const head = /^\*\*Item\b(.*?)\*\*$/.exec(c[0] ?? "");
    if (head) {
      const r = rangeOf(head[1]!);
      if (!r) return null;
      cur = { ...r, rows: [] };
      blocks.push(cur);
      continue;
    }
    if (!cur) return null;
    cur.rows.push(c);
  }
  return blocks;
}

/** the USD table lines of one section, whichever layout; null if not exactly one USD block */
function usdTable(section: string[]): string[] | null {
  const found: string[][] = [];
  for (let i = 0; i < section.length; i++) {
    const line = section[i]!;
    if (/^>\s*\[tab\]\s*USD\s*$/i.test(line.trim())) {
      const block: string[] = [];
      for (let j = i + 1; j < section.length && section[j]!.trim().startsWith(">"); j++)
        block.push(section[j]!.trim().replace(/^>\s?/, ""));
      found.push(block);
    }
    if (/^\*\*USD\*\*$/.test(line.trim())) {
      let j = i + 1;
      while (j < section.length && section[j]!.trim() === "") j++;
      const block: string[] = [];
      for (; j < section.length && section[j]!.trim().startsWith("|"); j++) block.push(section[j]!);
      found.push(block);
    }
    if (/<Tab\s+title="USD"\s*>/i.test(line)) {
      const block: string[] = [];
      let j = i + 1;
      for (; j < section.length && !/<\/Tab>/i.test(section[j]!); j++) block.push(section[j]!);
      if (j >= section.length) return null; // unterminated tab
      found.push(block);
    }
  }
  return found.length === 1 ? found[0]! : null;
}

function plain(cell: string): string {
  return cell
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // markdown link -> text
    .replace(/\*\*/g, "")
    .replace(/\\\$/g, "$")
    .replace(/[\u00ae\u2122]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function readSection(section: string[], g: GpuId, at: number): GpuReading {
  const table = usdTable(section);
  if (!table) return fail("LAYOUT_CHANGED", "not exactly one USD tab");
  const blocks = blocksOf(table);
  if (!blocks || blocks.length === 0) return fail("LAYOUT_CHANGED", "USD table header not understood");
  const live = blocks.filter((b) => b.from <= at && at < b.until);
  if (live.length === 0) return fail("LAYOUT_CHANGED", "no price block in force at fetch time");
  live.sort((a, b) => b.from - a.from);
  const block = live[0]!;
  const want = `NVIDIA ${g} NVLink`;
  const tok = new RegExp(`\\b${g}\\b`);
  const rows = block.rows.filter((r) => !/^preemptible\b/i.test(plain(r[0] ?? "")) && tok.test(plain(r[0] ?? "")));
  if (rows.length === 0) return fail("NO_ROW", `no on-demand ${g} row`);
  const readings = rows.map((r) => {
    const name = plain(r[0] ?? "");
    if (name !== want) return fail("LAYOUT_CHANGED", `unknown ${g} row name "${name.slice(0, 40)}"`);
    const per = plain(r[2] ?? "");
    if (!/^1 GPU hour$/i.test(per)) return fail("BAD_VALUE", `unit is "${per.slice(0, 20)}"`);
    const price = plain(r[1] ?? "");
    if (/^from\b/i.test(price)) return fail("BAD_VALUE", "price is a 'from' price");
    return priceReading(price, 1);
  });
  const bad = readings.find((r) => r.state !== "OK");
  if (bad) return bad;
  return agree(readings, `${g} rows`);
}

function parse(body: string, ctx?: ParseContext): ParseResult {
  const t = body.trimStart();
  if (t.length < 2000 || /^<(!doctype|html)/i.test(t)) return all(fail("FETCH_FAILED", "not the pricing markdown"));
  if (!/^#\s+Compute pricing/m.test(body)) return all(fail("LAYOUT_CHANGED", "title 'Compute pricing' missing"));
  // no fetch time given: the block in force now (Infinity never falls inside an open-ended block)
  const at = ctx?.at ?? Math.floor(Date.now() / 1000);

  // split into "####" sections; a "##"/"###" heading also closes a section
  const lines = body.split(/\r?\n/);
  const sections: { name: string; lines: string[] }[] = [];
  let cur: { name: string; lines: string[] } | null = null;
  for (const line of lines) {
    const h4 = /^####\s+(.*)$/.exec(line);
    if (h4) {
      cur = { name: plain(h4[1]!.split(",")[0]!), lines: [] };
      sections.push(cur);
      continue;
    }
    if (/^#{1,3}\s/.test(line)) {
      cur = null;
      continue;
    }
    if (cur) cur.lines.push(line);
  }

  const out = {} as ParseResult;
  for (const g of GPUS) {
    const tok = new RegExp(`^NVIDIA\\s+${g}\\b`);
    const mine = sections.filter((s) => tok.test(s.name));
    if (mine.length === 0) {
      out[g] = fail("NO_ROW", `no ${g} section`);
      continue;
    }
    const readings = mine.map((s) => readSection(s.lines, g, at));
    const bad = readings.find((r) => r.state !== "OK");
    out[g] = bad ?? agree(readings, `${g} platforms`);
  }
  return out;
}

export const nebius: CloudParser = { cloud: "nebius", version: "nebius/1", parse };
