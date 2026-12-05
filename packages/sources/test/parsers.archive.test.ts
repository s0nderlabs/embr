// Every parser on real archived pages across dates and layout changes. The pages are read from the
// local archives (never copied into the repo); these tests skip when the archives are absent.

import { describe, expect, test } from "bun:test";
import { listArchive, loadPage } from "../src/archive";
import { CLOUD_INFO } from "../src/clouds";
import { safeParse } from "../src/parse";
import type { CloudId } from "../src/types";
import { HAVE_ARCHIVE, parseArchived, view } from "./helpers";

type Case = [CloudId, string, Record<string, string>, string];

const CASES: Case[] = [
  // Verda JSON: daily ramp, parking page on Nov 14 00 UTC, today
  ["verda", "2026-10-01/12", { H100: "3.63", H200: "4.73", B200: "6.92" }, "Oct 1"],
  ["verda", "2026-11-14/00", { H100: "FETCH_FAILED", H200: "FETCH_FAILED", B200: "FETCH_FAILED" }, "Cloudflare parking page"],
  ["verda", "2026-11-19/10", { H100: "5.45", H200: "6.97", B200: "9.80" }, "agate-1 archive (C)"],
  ["verda", "2026-12-05/14", { H100: "5.56", H200: "7.40", B200: "10.44" }, "Dec 5"],
  // Nebius: <Tab> layout with a before/from date split, bold layout, blockquote layout
  ["nebius", "2026-09-30/18", { H100: "3.85", H200: "4.50", B200: "7.15" }, "Tab layout, 'before October 1' block in force"],
  ["nebius", "2026-10-01/12", { H100: "4.50", H200: "5.40", B200: "8.50" }, "Tab layout, 'from October 1' block in force"],
  ["nebius", "2026-10-12/12", { H100: "4.50", H200: "5.40", B200: "8.50" }, "Tab layout, three dated blocks"],
  ["nebius", "2026-10-25/12", { H100: "4.50", H200: "5.40", B200: "8.50" }, "bold **USD** layout"],
  ["nebius", "2026-11-14/00", { H100: "4.50", H200: "5.40", B200: "8.50" }, "blockquote layout"],
  ["nebius", "2026-12-05/14", { H100: "4.50", H200: "5.40", B200: "8.50" }, "blockquote layout, two B200 platforms"],
  // Lambda: 8x rows named "NVIDIA H100 SXM" before Nov 2, "NVIDIA HGX H100" after
  ["lambda", "2026-10-05/12", { H100: "3.99", H200: "NO_ROW", B200: "6.69" }, "old 8x names"],
  ["lambda", "2026-11-05/18", { H100: "4.59", H200: "NO_ROW", B200: "7.69" }, "HGX names, new price"],
  ["lambda", "2026-12-05/14", { H100: "4.59", H200: "NO_ROW", B200: "7.69" }, "Dec 5"],
  // CoreWeave: NA + EU tables until Nov 19; one unlabelled table on Dec 5 with new prices
  ["coreweave", "2026-10-05/12", { H100: "6.16", H200: "6.31", B200: "8.60" }, "REGION: NORTH AMERICA scope"],
  ["coreweave", "2026-11-19/10", { H100: "6.16", H200: "6.31", B200: "8.60" }, "agate-1 archive (C)"],
  ["coreweave", "2026-12-05/14", { H100: "8.07", H200: "8.14", B200: "14.38" }, "no region labels"],
  // Civo: caption tables, B200 N/A
  ["civo", "2026-10-01/12", { H100: "2.99", H200: "3.49", B200: "NOT_RENTABLE" }, "Oct 1"],
  ["civo", "2026-12-05/14", { H100: "2.99", H200: "3.49", B200: "NOT_RENTABLE" }, "Dec 5"],
  // Hyperstack: page_price_card layout until Nov 19, hsc-prcb + mobile copy on Dec 5
  ["hyperstack", "2026-10-05/12", { H100: "3.20", H200: "3.99", B200: "6.00" }, "old card layout"],
  ["hyperstack", "2026-11-19/10", { H100: "3.20", H200: "3.99", B200: "6.00" }, "agate-1 archive (C)"],
  ["hyperstack", "2026-12-05/14", { H100: "3.84", H200: "5.00", B200: "7.00" }, "new layout, desktop + mobile copies agree"],
];

describe.skipIf(!HAVE_ARCHIVE)("parsers on archived pages", () => {
  for (const [cloud, at, want, why] of CASES) {
    test(`${cloud} ${at} (${why})`, () => {
      const r = parseArchived(cloud, at);
      if (r === null) {
        console.warn(`archive page missing: ${cloud} ${at}`);
        return;
      }
      expect(view(r)).toEqual(want);
    });
  }

  test(
    "every archived page parses with no LAYOUT_CHANGED or BAD_VALUE (full sweep)",
    () => {
      const pages = listArchive();
      expect(pages.length).toBeGreaterThan(1000);
      const bad: string[] = [];
      let shaChecked = 0;
      for (const p of pages) {
        const page = loadPage(p);
        if (p.recorded_sha256) {
          shaChecked++;
          if (p.recorded_sha256 !== page.sha256) bad.push(`${p.cloud} ${p.hour} sha256 mismatch`);
        }
        const r = safeParse(CLOUD_INFO[p.cloud].parser, page.body, { at: p.fetched_at });
        for (const [g, x] of Object.entries(r))
          if (x.state === "LAYOUT_CHANGED" || x.state === "BAD_VALUE") bad.push(`${p.cloud} ${new Date(p.hour * 1000).toISOString()} ${g} ${x.state} ${x.reason}`);
      }
      expect(bad).toEqual([]);
      expect(shaChecked).toBeGreaterThan(1000);
    },
    120_000,
  );
});
