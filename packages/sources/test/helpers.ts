import { readFileSync } from "node:fs";
import { join } from "node:path";
import { archivesPresent, findPage, loadPage } from "../src/archive";
import { CLOUD_INFO } from "../src/clouds";
import { safeParse } from "../src/parse";
import type { CloudId, ParseResult } from "../src/types";

const DIR = join(import.meta.dir, "fixtures");

/**
 * Load a tiny hand-made fixture. HTML fixtures are padded with a large HTML comment so they pass
 * the parsers' "real page size" gate (comments are stripped before reading). "{DASH}" stands for
 * the em dash character that Nebius prints in dated headers (kept out of the repo's files).
 */
export function fixture(name: string, opts: { pad?: number } = {}): string {
  let s = readFileSync(join(DIR, name), "utf8").replaceAll("{DASH}", "\u2014");
  if (opts.pad) s = s.replace("<body>", `<body><!-- ${"x".repeat(opts.pad)} -->`);
  return s;
}

export const HAVE_ARCHIVE = archivesPresent().A || archivesPresent().C;

/** Parse an archived page of a cloud for "YYYY-MM-DD/HH"; null when the archive is absent. */
export function parseArchived(cloud: CloudId, dateHour: string): ParseResult | null {
  const p = findPage(cloud, dateHour);
  if (!p) return null;
  const page = loadPage(p);
  return safeParse(CLOUD_INFO[cloud].parser, page.body, { at: p.fetched_at });
}

/** compact view: "4.50" for OK, else the state */
export function view(r: ParseResult): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [g, x] of Object.entries(r)) out[g] = x.state === "OK" ? (x.value_u / 1_000_000).toFixed(2) : x.state;
  return out;
}
